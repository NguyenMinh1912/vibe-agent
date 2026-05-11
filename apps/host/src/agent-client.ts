import {
  AGENT_CLOSE_TOKEN_REVOKED,
  AgentLinkClientFrameSchema,
  PROTOCOL_VERSION,
  type AgentHelloFrame,
  type AgentRpcResultFrame,
} from "@vibe/host-protocol";
import { hostname as osHostname, platform as osPlatform } from "node:os";
import { WebSocket } from "ws";

/**
 * Method dispatch table. Each handler validates its own `params` shape
 * and returns a serialisable result. The transport wraps thrown errors
 * into structured `rpc-result` failure frames.
 */
type MethodHandler = (params: unknown) => Promise<unknown> | unknown;

const methods: Record<string, MethodHandler> = {
  /**
   * Smoke-test RPC — the web's `/api/v1/host-status?hostId=...` route
   * fans out to this and shows the result to confirm the WS-RPC channel
   * actually round-trips. Mirrors the existing HTTP `/health` payload so
   * the response shape doesn't have to grow during M2.
   */
  health: () => ({
    ok: true as const,
    version: PROTOCOL_VERSION,
    name: "vibe-agent",
  }),
};

type AgentClientOptions = {
  webUrl: string;
  apiKey: string;
  /**
   * Override the initial reconnect delay (ms). Bounded backoff goes up
   * to 30s; mainly here so tests can shrink the timing.
   */
  initialBackoffMs?: number;
};

type Handle = {
  /** Stop attempting to (re)connect and close any active socket. */
  stop(): void;
};

const MAX_BACKOFF_MS = 30_000;
const HELLO_TIMEOUT_MS = 5_000;

/**
 * Persistent WebSocket the host opens to the web app. Authenticates with
 * a bearer API key, sends a `hello` frame on connect, then services
 * `rpc-call` frames until the web hangs up.
 *
 * Reconnect is automatic with exponential backoff. The one exception is
 * a `4001 token_revoked` close — the key has been rotated or the host
 * deleted, so retrying is pointless and would just log-spam. The
 * operator pastes the new key and restarts the agent.
 */
export function startAgentClient(opts: AgentClientOptions): Handle {
  let stopped = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: NodeJS.Timeout | null = null;
  let helloTimer: NodeJS.Timeout | null = null;
  let backoffMs = opts.initialBackoffMs ?? 1_000;

  const wsUrl =
    opts.webUrl.replace(/^http/, "ws").replace(/\/$/, "") +
    "/api/v1/host-agent/socket";

  const hello: AgentHelloFrame = {
    type: "hello",
    protocolVersion: PROTOCOL_VERSION,
    clientInfo: {
      hostname: osHostname(),
      platform: osPlatform(),
      appVersion: process.env.npm_package_version,
    },
    runningSessions: [],
  };

  const scheduleReconnect = (): void => {
    if (stopped) return;
    if (reconnectTimer) return;
    const delay = Math.min(backoffMs, MAX_BACKOFF_MS);
    console.log(`[host-agent] reconnecting in ${delay}ms`);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
      connect();
    }, delay);
  };

  function connect(): void {
    if (stopped) return;
    console.log(`[host-agent] connecting to ${wsUrl}`);
    const sock = new WebSocket(wsUrl, {
      headers: {
        authorization: `Bearer ${opts.apiKey}`,
      },
    });
    ws = sock;

    helloTimer = setTimeout(() => {
      // If we couldn't send hello in time, the socket is wedged before
      // open — terminate so the close handler can drive a reconnect.
      console.warn("[host-agent] hello send timeout, terminating");
      sock.terminate();
    }, HELLO_TIMEOUT_MS);

    sock.on("open", () => {
      if (helloTimer) {
        clearTimeout(helloTimer);
        helloTimer = null;
      }
      try {
        sock.send(JSON.stringify(hello));
        console.log("[host-agent] connected, hello sent");
        // Successful round-trip resets backoff so a flap doesn't leave
        // us stuck at 30s once the network recovers.
        backoffMs = opts.initialBackoffMs ?? 1_000;
      } catch (err) {
        console.error("[host-agent] failed to send hello:", err);
        sock.terminate();
      }
    });

    sock.on("message", (raw) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString("utf8"));
      } catch {
        return;
      }
      const result = AgentLinkClientFrameSchema.safeParse(parsed);
      if (!result.success) return;
      const frame = result.data;
      if (frame.type !== "rpc-call") return;
      void dispatchRpc(sock, frame.id, frame.method, frame.params);
    });

    sock.on("close", (code, reasonBuf) => {
      const reason = reasonBuf?.toString("utf8") ?? "";
      if (helloTimer) {
        clearTimeout(helloTimer);
        helloTimer = null;
      }
      console.log(`[host-agent] disconnected: code=${code} reason=${reason}`);
      ws = null;
      if (code === AGENT_CLOSE_TOKEN_REVOKED) {
        console.error(
          "[host-agent] api key revoked — not reconnecting. Update VIBE_HOST_KEY and restart.",
        );
        stopped = true;
        return;
      }
      scheduleReconnect();
    });

    sock.on("error", (err) => {
      // The `close` handler runs next and drives reconnect. We just
      // log here so errors aren't swallowed.
      console.warn(`[host-agent] socket error: ${err.message}`);
    });
  }

  connect();

  return {
    stop() {
      stopped = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (helloTimer) {
        clearTimeout(helloTimer);
        helloTimer = null;
      }
      if (ws) {
        try {
          ws.close(1000, "shutting down");
        } catch {
          // best-effort
        }
      }
    },
  };
}

async function dispatchRpc(
  ws: WebSocket,
  id: string,
  method: string,
  params: unknown,
): Promise<void> {
  const send = (frame: AgentRpcResultFrame): void => {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(frame));
  };

  const handler = methods[method];
  if (!handler) {
    send({
      type: "rpc-result",
      id,
      ok: false,
      error: { code: "not_found", message: `unknown method: ${method}` },
    });
    return;
  }

  try {
    const result = await handler(params);
    send({ type: "rpc-result", id, ok: true, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    send({
      type: "rpc-result",
      id,
      ok: false,
      error: { code: "internal", message },
    });
  }
}
