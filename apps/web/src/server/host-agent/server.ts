import "server-only";

import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

import { AgentHelloFrameSchema } from "@vibe/host-protocol";
import { WebSocket, WebSocketServer, type RawData } from "ws";

import { hashHostKey } from "./token";
import {
  findHostByTokenHash,
  markHostConnected,
  markHostDisconnected,
  markHostSeen,
} from "./repository";
import { getHostConnectionRegistry } from "./registry";

type AttachOpts = {
  path: string;
};

type AttachHandle = {
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void;
};

/**
 * Mount the host-agent WebSocket endpoint. Hosts dial this URL on boot,
 * authenticate with `Authorization: Bearer <apiKey>`, send a `hello`
 * frame, and then service RPC calls from the web until disconnect.
 *
 * Mirrors `attachBrowserStream` from `@/server/ws/server` but for the
 * other side of the boundary — there, the browser is the client and we
 * verify a session cookie; here, `apps/host` is the client and we
 * verify a per-host API key.
 */
export function attachHostAgentServer(opts: AttachOpts): AttachHandle {
  const wss = new WebSocketServer({ noServer: true });

  wss.on("connection", (ws: WebSocket, _req: IncomingMessage, ctx: ConnectionContext) => {
    const { hostId } = ctx;
    const registry = getHostConnectionRegistry();

    // The first frame MUST be `hello`; until we see it we can't claim
    // the registry slot or mark the host connected. A short timer keeps
    // a stuck client from holding the slot half-open forever.
    let conn: ReturnType<typeof registry.claim> | null = null;
    const helloTimeout = setTimeout(() => {
      if (!conn) {
        try {
          ws.close(1002, "hello frame timeout");
        } catch {
          // best-effort
        }
      }
    }, 10_000);

    // Three-strikes liveness: ping every 15s, terminate after three
    // consecutive missed pongs (~45s of silence). The previous one-strike
    // rule was too sensitive to transient network blips — a single GC
    // pause or wifi hiccup on the host side was enough to kill an
    // otherwise healthy connection. Termination still flows through the
    // `close` handler → `markHostDisconnected` (VIBE-90), so detection of
    // truly dead hosts arrives within ~45s of the last good pong.
    let missedPongs = 0;
    const MAX_MISSED_PONGS = 3;
    // Debounce `last_seen_at` writes so the 15s pong cadence doesn't
    // translate into an UPDATE every 15s. One write per minute is plenty
    // for the "last seen X ago" UI hint and keeps the row cool.
    let lastSeenWriteAt = 0;
    const LAST_SEEN_MIN_INTERVAL_MS = 60_000;
    ws.on("pong", () => {
      missedPongs = 0;
      if (!conn) return;
      const now = Date.now();
      if (now - lastSeenWriteAt < LAST_SEEN_MIN_INTERVAL_MS) return;
      lastSeenWriteAt = now;
      void markHostSeen(hostId).catch((err) => {
        console.error(
          `[host-agent] failed to bump last_seen_at for host ${hostId}:`,
          err,
        );
      });
    });
    const heartbeat = setInterval(() => {
      if (missedPongs >= MAX_MISSED_PONGS) {
        ws.terminate();
        return;
      }
      missedPongs += 1;
      try {
        ws.ping();
      } catch {
        // ws will fire close shortly
      }
    }, 15_000);

    ws.on("message", (raw: RawData) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString("utf8"));
      } catch {
        // Drop garbage; the host's own validators should catch this in tests.
        return;
      }

      if (!conn) {
        const hello = AgentHelloFrameSchema.safeParse(parsed);
        if (!hello.success) {
          try {
            ws.close(1002, "expected hello frame");
          } catch {
            // best-effort
          }
          return;
        }
        clearTimeout(helloTimeout);
        conn = registry.claim(hostId, hello.data, ws);
        void markHostConnected(hostId, {
          protocolVersion: hello.data.protocolVersion,
          clientInfo: hello.data.clientInfo ?? null,
        }).catch((err) => {
          console.error(
            `[host-agent] failed to mark host ${hostId} connected:`,
            err,
          );
        });
        // The instrumentation-time reconciler usually loses the race
        // against the host's dial-back, so its `reattachAgentRun` calls
        // throw HostDisconnectedError and the still-running tmux ends
        // up with no live consumer. Re-run reconcile here now that the
        // registry slot is populated — the next RPC will land on this
        // very WS. Dynamic import keeps the host-agent ↔ sessions
        // import graph acyclic. Scoped to `hostId` so reconnects on
        // one host don't disturb sessions pinned to another.
        void (async () => {
          try {
            const { reconcileRunningSessions } = await import(
              "@/server/sessions/agent"
            );
            await reconcileRunningSessions({ hostId });
          } catch (err) {
            console.error(
              `[host-agent] reconcile on connect failed for host ${hostId}:`,
              err,
            );
          }
        })();
        return;
      }

      conn.handleFrame(parsed);
    });

    ws.on("close", () => {
      clearInterval(heartbeat);
      clearTimeout(helloTimeout);
      if (conn) {
        // Skip the DB write when we initiated the close ourselves —
        // supersede already wrote `connected` for the replacement,
        // token rotation parked the row at `awaiting_connection`, and
        // `closeAll()` runs as the web process is exiting. Otherwise the
        // host hung up (process exit, network drop, heartbeat timeout)
        // and the DB still needs to flip to `disconnected`.
        if (!conn.isClosedLocally) {
          void markHostDisconnected(hostId).catch((err) => {
            console.error(
              `[host-agent] failed to mark host ${hostId} disconnected:`,
              err,
            );
          });
        }
        conn.close(1000, "ws closed");
      }
    });
  });

  return {
    handleUpgrade(req, socket, head) {
      void authenticate(req)
        .then((ctx) => {
          if (!ctx) {
            socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
            socket.destroy();
            return;
          }
          wss.handleUpgrade(req, socket, head, (ws) => {
            wss.emit("connection", ws, req, ctx);
          });
        })
        .catch((err) => {
          console.error("[host-agent] auth error during upgrade:", err);
          socket.write("HTTP/1.1 500 Internal Server Error\r\n\r\n");
          socket.destroy();
        });

      void opts; // satisfies the unused-binding lint
    },
  };
}

type ConnectionContext = {
  hostId: string;
};

async function authenticate(
  req: IncomingMessage,
): Promise<ConnectionContext | null> {
  const header = req.headers["authorization"];
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const plaintext = match[1].trim();
  if (!plaintext) return null;

  const tokenHash = hashHostKey(plaintext);
  const host = await findHostByTokenHash(tokenHash);
  if (!host) return null;
  return { hostId: host.id };
}

let websocketShutdownHookRegistered = false;

/** Register a one-time SIGTERM handler that closes every host connection. */
export function registerHostAgentShutdownHook(): void {
  if (websocketShutdownHookRegistered) return;
  websocketShutdownHookRegistered = true;
  const shutdown = (signal: NodeJS.Signals): void => {
    getHostConnectionRegistry().closeAll(`server shutting down (${signal})`);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
