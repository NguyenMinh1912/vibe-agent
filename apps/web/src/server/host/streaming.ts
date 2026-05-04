import "server-only";

import {
  PROTOCOL_VERSION,
  ServerMessageSchema,
  type ServerMessage,
  type StreamKind,
  type SubscribeMessage,
} from "@vibe/host-protocol";
import { WebSocket } from "ws";

import { ApiError } from "@/lib/api";

/**
 * Subscribe to a host-side stream and receive `ServerMessage`s as an
 * async iterator until the stream ends, errors, or `signal` aborts.
 *
 * Each call opens its own WebSocket connection to `apps/host`. That's
 * fine for the early phases — every browser-facing SSE endpoint already
 * holds one connection per tab. A future refactor can multiplex N
 * subscriptions over a single shared WS once the access pattern is known.
 *
 * Throws `ApiError.internal` if the host is unreachable or rejects auth.
 */
export async function* subscribeHostStream(
  kind: StreamKind,
  params: Record<string, unknown> | undefined,
  signal: AbortSignal,
): AsyncGenerator<ServerMessage, void, unknown> {
  const url = process.env.HOST_SERVICE_URL?.trim();
  const token = process.env.HOST_SERVICE_TOKEN?.trim();
  if (!url || !token) {
    throw new Error(
      "subscribeHostStream requires HOST_SERVICE_URL and HOST_SERVICE_TOKEN",
    );
  }

  const wsUrl = url.replace(/^http/, "ws").replace(/\/$/, "") + "/v1/stream";
  const ws = new WebSocket(wsUrl, {
    headers: {
      authorization: `Bearer ${token}`,
      "x-host-protocol-version": PROTOCOL_VERSION,
    },
  });

  // Wait for the connection to open or abort, propagating either upstream.
  await new Promise<void>((resolve, reject) => {
    const onOpen = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(
        ApiError.internal(`host stream unreachable: ${err.message}`),
      );
    };
    const onAbort = () => {
      cleanup();
      ws.close();
      reject(ApiError.internal("subscribe aborted before open"));
    };
    const cleanup = () => {
      ws.off("open", onOpen);
      ws.off("error", onError);
      signal.removeEventListener("abort", onAbort);
    };
    ws.on("open", onOpen);
    ws.on("error", onError);
    signal.addEventListener("abort", onAbort, { once: true });
  });

  // We chose a fixed sub id per WS — only one subscription per connection
  // for now (see comment above). Anything else would need a per-call id.
  const subId = "1";
  const subscribe: SubscribeMessage = {
    type: "subscribe",
    id: subId,
    kind,
    params,
  };
  ws.send(JSON.stringify(subscribe));

  // Buffered async-iterator bridge: messages land in `queue`, the
  // generator drains them. Closing the queue (via end / error / abort)
  // unblocks any pending `take()` so the caller's `for await` exits.
  const queue: ServerMessage[] = [];
  const pending: Array<(msg: ServerMessage | null) => void> = [];
  let closed = false;

  function push(msg: ServerMessage): void {
    if (closed) return;
    const next = pending.shift();
    if (next) next(msg);
    else queue.push(msg);
  }
  function close(): void {
    if (closed) return;
    closed = true;
    while (pending.length) pending.shift()!(null);
  }

  ws.on("message", (raw) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString("utf8"));
    } catch {
      return;
    }
    const result = ServerMessageSchema.safeParse(parsed);
    if (!result.success) return;
    push(result.data);
  });
  ws.on("close", () => close());
  ws.on("error", () => close());

  const onAbort = () => {
    try {
      ws.send(JSON.stringify({ type: "unsubscribe", id: subId }));
    } catch {
      // ignore — the close below will tear it all down anyway
    }
    ws.close();
  };
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    while (true) {
      if (queue.length > 0) {
        yield queue.shift()!;
        continue;
      }
      if (closed) return;
      const msg = await new Promise<ServerMessage | null>((resolve) => {
        pending.push(resolve);
      });
      if (msg === null) return;
      yield msg;
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close();
    }
  }
}
