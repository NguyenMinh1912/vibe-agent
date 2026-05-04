import type {
  ChunkMessage,
  EndMessage,
  StreamErrorMessage,
  StreamKind,
  SubscribeMessage,
} from "@vibe/host-protocol";

/**
 * Per-subscription emitter passed to a stream handler. The handler calls
 * `emit(payload)` for each chunk, then either `end()` or `error()` to
 * close the subscription. `signal` is aborted when the client
 * unsubscribes or the WS connection drops, so handlers can tear down
 * their child processes / file watchers / event listeners.
 */
export type StreamEmitter = {
  emit(payload: unknown): void;
  end(reason?: string): void;
  error(code: string, message: string): void;
  readonly signal: AbortSignal;
};

/**
 * Implementation contract for a subscription kind. The handler kicks off
 * whatever long-running work the subscription represents and reports
 * results through the emitter. Returning isn't meaningful — the lifecycle
 * is driven by `emitter.end()` / `emitter.error()` / `signal` aborts.
 */
export type StreamHandler = (
  params: Record<string, unknown> | undefined,
  emitter: StreamEmitter,
) => Promise<void> | void;

const handlers = new Map<StreamKind, StreamHandler>();

export function registerStream(kind: StreamKind, handler: StreamHandler): void {
  if (handlers.has(kind)) {
    throw new Error(`stream kind already registered: ${kind}`);
  }
  handlers.set(kind, handler);
}

export function getStreamHandler(kind: StreamKind): StreamHandler | undefined {
  return handlers.get(kind);
}

/**
 * Connection-level subscription state: tracks which subscription IDs are
 * active so unsubscribe / disconnect can abort the right handler.
 */
export class ConnectionSubscriptions {
  private readonly subs = new Map<string, AbortController>();

  constructor(
    private readonly send: (
      msg: ChunkMessage | EndMessage | StreamErrorMessage,
    ) => void,
  ) {}

  start(msg: SubscribeMessage): void {
    const handler = getStreamHandler(msg.kind);
    if (!handler) {
      this.send({
        type: "error",
        id: msg.id,
        code: "unknown_kind",
        message: `Unknown stream kind: ${msg.kind}`,
      });
      return;
    }
    if (this.subs.has(msg.id)) {
      this.send({
        type: "error",
        id: msg.id,
        code: "duplicate_id",
        message: `Subscription id already in use: ${msg.id}`,
      });
      return;
    }

    const ctrl = new AbortController();
    this.subs.set(msg.id, ctrl);

    const emitter: StreamEmitter = {
      signal: ctrl.signal,
      emit: (payload) => {
        if (ctrl.signal.aborted) return;
        this.send({ type: "chunk", id: msg.id, payload });
      },
      end: (reason) => {
        if (ctrl.signal.aborted) return;
        ctrl.abort();
        this.subs.delete(msg.id);
        this.send({ type: "end", id: msg.id, reason });
      },
      error: (code, message) => {
        if (ctrl.signal.aborted) return;
        ctrl.abort();
        this.subs.delete(msg.id);
        this.send({ type: "error", id: msg.id, code, message });
      },
    };

    Promise.resolve(handler(msg.params, emitter)).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      emitter.error("handler_threw", message);
    });
  }

  cancel(id: string): void {
    const ctrl = this.subs.get(id);
    if (!ctrl) return;
    ctrl.abort();
    this.subs.delete(id);
    this.send({ type: "end", id, reason: "unsubscribed" });
  }

  cancelAll(reason: string): void {
    for (const [id, ctrl] of this.subs) {
      ctrl.abort();
      // No need to notify — the connection is gone.
      void id;
    }
    this.subs.clear();
    void reason;
  }
}
