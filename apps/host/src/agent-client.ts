import {
  AGENT_CLOSE_TOKEN_REVOKED,
  AgentLinkClientFrameSchema,
  PROTOCOL_VERSION,
  type AgentHelloFrame,
  type AgentRpcResultFrame,
} from "@vibe/host-protocol";
import { hostname as osHostname, platform as osPlatform } from "node:os";
import { WebSocket } from "ws";

import { methods } from "./agent-rpc";
import { toErrorBody } from "./lib/error";
import { createLogger } from "./lib/log";
import {
  AGENT_LINK_HELLO_TIMEOUT_MS,
  AGENT_LINK_INITIAL_BACKOFF_MS,
  AGENT_LINK_MAX_BACKOFF_MS,
} from "./lib/timings";
import { ConnectionSubscriptions } from "./streaming/registry";

const log = createLogger("host-agent");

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
  let backoffMs = opts.initialBackoffMs ?? AGENT_LINK_INITIAL_BACKOFF_MS;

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
    const delay = Math.min(backoffMs, AGENT_LINK_MAX_BACKOFF_MS);
    log.info("reconnecting", { delayMs: delay });
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      backoffMs = Math.min(backoffMs * 2, AGENT_LINK_MAX_BACKOFF_MS);
      connect();
    }, delay);
  };

  function connect(): void {
    if (stopped) return;
    log.info("connecting", { url: wsUrl });
    const sock = new WebSocket(wsUrl, {
      headers: {
        authorization: `Bearer ${opts.apiKey}`,
      },
    });
    ws = sock;

    // Reuse the existing inbound-WS subscription machinery. Its `send`
    // wants ChunkMessage / EndMessage / StreamErrorMessage — translate
    // those onto the new agent-link `stream-chunk` / `-end` / `-error`
    // frame type strings so the web's OpenHostConnection can route them.
    const subs = new ConnectionSubscriptions((msg) => {
      if (sock.readyState !== WebSocket.OPEN) return;
      const frameType =
        msg.type === "chunk"
          ? "stream-chunk"
          : msg.type === "end"
            ? "stream-end"
            : "stream-error";
      sock.send(JSON.stringify({ ...msg, type: frameType }));
    });

    helloTimer = setTimeout(() => {
      // If we couldn't send hello in time, the socket is wedged before
      // open — terminate so the close handler can drive a reconnect.
      log.warn("hello send timeout, terminating");
      sock.terminate();
    }, AGENT_LINK_HELLO_TIMEOUT_MS);

    sock.on("open", () => {
      if (helloTimer) {
        clearTimeout(helloTimer);
        helloTimer = null;
      }
      try {
        sock.send(JSON.stringify(hello));
        log.info("connected, hello sent");
        // Successful round-trip resets backoff so a flap doesn't leave
        // us stuck at 30s once the network recovers.
        backoffMs = opts.initialBackoffMs ?? AGENT_LINK_INITIAL_BACKOFF_MS;
      } catch (err) {
        log.error("failed to send hello", err);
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
      switch (frame.type) {
        case "rpc-call":
          void dispatchRpc(sock, frame.id, frame.method, frame.params);
          return;
        case "stream-open":
          // ConnectionSubscriptions expects a SubscribeMessage with
          // `type: 'subscribe'`; the agent-link frame is the same shape
          // minus that field, so adapt it here. The kind is opaque on
          // the wire but the stream registry will reject unknown
          // kinds with a typed error.
          subs.start({
            type: "subscribe",
            id: frame.id,
            kind: frame.kind as never,
            params: frame.params,
          });
          return;
        case "stream-close":
          subs.cancel(frame.id);
          return;
      }
    });

    sock.on("close", (code, reasonBuf) => {
      const reason = reasonBuf?.toString("utf8") ?? "";
      if (helloTimer) {
        clearTimeout(helloTimer);
        helloTimer = null;
      }
      log.info("disconnected", { code, reason });
      // Tear down any subscriptions tied to this socket so their
      // child processes / file watchers / event listeners stop.
      subs.cancelAll("connection_closed");
      ws = null;
      if (code === AGENT_CLOSE_TOKEN_REVOKED) {
        log.error(
          "api key revoked — not reconnecting. Update VIBE_HOST_KEY and restart.",
          new Error("token_revoked"),
        );
        stopped = true;
        return;
      }
      scheduleReconnect();
    });

    sock.on("error", (err) => {
      // The `close` handler runs next and drives reconnect. We just
      // log here so errors aren't swallowed.
      log.warn("socket error", { message: err.message });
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
    // Reuse the legacy HTTP error mapping so HostError + ZodError carry
    // the same code/message they would have from `/v1/*` — the web's
    // ws-rpc adapter then translates these into `ApiError` the same way
    // the HTTP adapter does today.
    const { body } = toErrorBody(err);
    send({
      type: "rpc-result",
      id,
      ok: false,
      error: { code: body.error.code, message: body.error.message },
    });
  }
}
