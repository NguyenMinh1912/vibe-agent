"use client";

import {
  ServerMessageSchema,
  type ActionKind,
  type ActionParams,
  type ServerMessage,
  type StreamKind,
  type StreamParams,
} from "./protocol";

const STREAM_PATH = "/api/v1/ws";

type EventHandler<P> = (payload: P) => void;
type EndHandler = (reason: string | undefined) => void;
type ErrorHandler = (error: { code: string; message: string }) => void;

type Subscription<K extends StreamKind = StreamKind> = {
  kind: K;
  params: StreamParams[K];
  onEvent: EventHandler<unknown>;
  onEnd?: EndHandler;
  onError?: ErrorHandler;
  // Fired right before the subscription is re-sent after a reconnect (never
  // on the first connect). Lets stream consumers reset stale view state —
  // e.g. a terminal clearing xterm before the server replays its whole log
  // from byte 1 again, so the replay repaints instead of stacking on top.
  onResubscribe?: () => void;
  // True once a `subscribe` message has actually been sent for this id. Used
  // to tell a genuine reconnect (replay) apart from the first send.
  sent?: boolean;
};

type PendingRequest = {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
};

const RECONNECT_BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 15000, 30000];

type ConnectionState = "idle" | "connecting" | "open" | "reconnecting";

/**
 * One WebSocket per browser tab, multiplexed across every issue
 * drawer / session pane / terminal currently mounted.
 *
 * Why singleton: HTTP/1.1 caps a browser at 6 connections per origin
 * (shared across tabs). The old per-stream SSE design hit the cap with
 * just an issue drawer + session pane open. With a single WS, every
 * concurrent stream rides the same socket — browsers treat it as one
 * connection regardless of how many subscriptions live on it.
 */
class WebSocketClient {
  private ws: WebSocket | null = null;
  private state: ConnectionState = "idle";
  private subs = new Map<string, Subscription>();
  private requests = new Map<string, PendingRequest>();
  private nextId = 1;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectListeners = new Set<() => void>();

  subscribe<K extends StreamKind>(
    kind: K,
    params: StreamParams[K],
    onEvent: EventHandler<unknown>,
    opts?: {
      onEnd?: EndHandler;
      onError?: ErrorHandler;
      onResubscribe?: () => void;
    },
  ): () => void {
    const id = this.allocateId();
    const sub: Subscription<K> = {
      kind,
      params,
      onEvent,
      onEnd: opts?.onEnd,
      onError: opts?.onError,
      onResubscribe: opts?.onResubscribe,
    };
    this.subs.set(id, sub as Subscription);

    this.ensureConnection();
    if (this.state === "open" && this.ws) {
      this.send({ type: "subscribe", id, kind, params });
      sub.sent = true;
    }
    // If not open yet, the resubscribe loop in onOpen will fire when ready.

    return () => {
      if (!this.subs.has(id)) return;
      this.subs.delete(id);
      if (this.state === "open" && this.ws) {
        this.send({ type: "unsubscribe", id });
      }
    };
  }

  request<K extends ActionKind>(
    action: K,
    params: ActionParams[K],
  ): Promise<unknown> {
    return new Promise<unknown>((resolve, reject) => {
      const id = this.allocateId();
      this.requests.set(id, { resolve, reject });
      const send = () => this.send({ type: "request", id, action, params });

      this.ensureConnection();
      if (this.state === "open") {
        send();
      } else {
        // Queue: re-attempt once connected. If the connection ultimately
        // fails (max retries), we'll still end up with the request
        // pending — the caller can retry. This avoids dropping the
        // request silently while the socket is mid-handshake.
        this.connectListeners.add(send);
      }
    });
  }

  // ---- internal -----------------------------------------------------------

  private allocateId(): string {
    const id = String(this.nextId);
    this.nextId += 1;
    return id;
  }

  private ensureConnection(): void {
    if (this.ws && (this.state === "open" || this.state === "connecting")) {
      return;
    }
    this.connect();
  }

  private connect(): void {
    if (typeof window === "undefined") return;
    this.state = "connecting";
    const url = buildWsUrl();
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      void err;
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.addEventListener("open", () => {
      this.state = "open";
      this.reconnectAttempts = 0;
      // Replay every active subscription so a reconnect transparently
      // rebuilds the same view of streams the caller registered.
      for (const [id, sub] of this.subs) {
        // A sub already sent before this `open` means we dropped and are
        // reconnecting — the server will replay the stream from the start,
        // so let the consumer reset stale view state first. Subs first sent
        // here (registered while connecting) are an initial subscribe and
        // must not fire it.
        if (sub.sent) sub.onResubscribe?.();
        this.send({
          type: "subscribe",
          id,
          kind: sub.kind,
          params: sub.params,
        });
        sub.sent = true;
      }
      // Drain queued sends (requests issued before open).
      const pending = [...this.connectListeners];
      this.connectListeners.clear();
      for (const fn of pending) fn();
    });

    ws.addEventListener("message", (e) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(typeof e.data === "string" ? e.data : "");
      } catch {
        return;
      }
      const result = ServerMessageSchema.safeParse(parsed);
      if (!result.success) return;
      this.handleServerMessage(result.data);
    });

    ws.addEventListener("close", () => {
      this.handleClose();
    });

    ws.addEventListener("error", () => {
      // ws will fire `close` next — single source of truth for retry.
    });
  }

  private handleServerMessage(msg: ServerMessage): void {
    if (msg.type === "ready") return;
    if (msg.type === "event") {
      const sub = this.subs.get(msg.id);
      if (!sub) return;
      sub.onEvent(msg.payload);
      return;
    }
    if (msg.type === "end") {
      const sub = this.subs.get(msg.id);
      if (!sub) return;
      this.subs.delete(msg.id);
      sub.onEnd?.(msg.reason);
      return;
    }
    if (msg.type === "response") {
      const pending = this.requests.get(msg.id);
      if (pending) {
        this.requests.delete(msg.id);
        if (msg.ok) pending.resolve(msg.data);
        else pending.reject(new WSRequestError(msg.error.code, msg.error.message));
        return;
      }
      // Some "responses" are server-initiated errors keyed by a
      // subscription id (bad params, unknown kind). Surface them to the
      // subscription so the caller can react instead of silently waiting.
      if (!msg.ok) {
        const sub = this.subs.get(msg.id);
        if (sub) {
          this.subs.delete(msg.id);
          sub.onError?.(msg.error);
        }
      }
    }
  }

  private handleClose(): void {
    this.ws = null;
    // Reject in-flight requests so callers don't hang. Subscriptions
    // stay in `subs` so they replay on reconnect.
    for (const [id, p] of this.requests) {
      p.reject(new WSRequestError("disconnected", "WebSocket disconnected"));
      this.requests.delete(id);
    }
    if (this.subs.size === 0 && this.connectListeners.size === 0) {
      this.state = "idle";
      return;
    }
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    this.state = "reconnecting";
    const idx = Math.min(
      this.reconnectAttempts,
      RECONNECT_BACKOFF_MS.length - 1,
    );
    const base = RECONNECT_BACKOFF_MS[idx];
    const jitter = Math.floor(Math.random() * 250);
    this.reconnectAttempts += 1;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, base + jitter);
  }

  private send(msg: object): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }
}

function buildWsUrl(): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${STREAM_PATH}`;
}

export class WSRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "WSRequestError";
  }
}

let singleton: WebSocketClient | null = null;

export function getWsClient(): WebSocketClient {
  if (!singleton) singleton = new WebSocketClient();
  return singleton;
}

// ---- React-friendly helpers ----------------------------------------------

/**
 * Subscribe-with-cleanup helper for hooks. Runs your `onEvent` handler for
 * each chunk and returns a function that unsubscribes — drop it in a
 * `useEffect` cleanup. Generic over the typed `StreamParams[K]` shape so
 * each kind's params object is checked at the call site.
 */
export function subscribe<K extends StreamKind>(
  kind: K,
  params: StreamParams[K],
  onEvent: EventHandler<unknown>,
  opts?: {
    onEnd?: EndHandler;
    onError?: ErrorHandler;
    onResubscribe?: () => void;
  },
): () => void {
  return getWsClient().subscribe(kind, params, onEvent, opts);
}

export async function request<K extends ActionKind>(
  action: K,
  params: ActionParams[K],
): Promise<unknown> {
  return getWsClient().request(action, params);
}
