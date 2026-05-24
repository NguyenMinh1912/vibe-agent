import "server-only";

import {
  ActionParamsSchema,
  StreamParamsSchema,
  type ActionKind,
  type RequestMessage,
  type ServerMessage,
  type Session,
  type StreamKind,
  type SubscribeMessage,
} from "@/lib/ws/protocol";
import { createLogger } from "@/server/log";

import { getActionHandler, type ActionHandler } from "./actions";
import { getStreamHandler, type StreamHandler } from "./handlers";

const log = createLogger("ws-registry");

/**
 * Per-subscription emitter passed to a stream handler. Mirrors
 * `apps/host/src/streaming/registry.ts` but `emit` is typed `unknown`
 * because each stream kind defines its own payload shape (base64 chunk,
 * AgentEventDTO, IssueEvent, etc.).
 */
export type StreamEmitter = {
  emit(payload: unknown): void;
  end(reason?: string): void;
  error(code: string, message: string): void;
  readonly signal: AbortSignal;
  readonly session: Session;
};

export type ActionContext = {
  session: Session;
};

/**
 * Tracks every active subscription on a single WS connection. Cancelling
 * an id aborts its `AbortController`, which is what handlers chain into
 * their child processes / file tails / pubsub unsubscribes.
 */
export class ConnectionRegistry {
  private readonly subs = new Map<string, AbortController>();

  constructor(
    private readonly send: (msg: ServerMessage) => void,
    private readonly session: Session,
  ) {}

  startStream(msg: SubscribeMessage): void {
    if (this.subs.has(msg.id)) {
      this.send({
        type: "response",
        id: msg.id,
        ok: false,
        error: {
          code: "duplicate_id",
          message: `Subscription id already in use: ${msg.id}`,
        },
      });
      return;
    }
    const handler = getStreamHandler(msg.kind);
    if (!handler) {
      this.send({
        type: "response",
        id: msg.id,
        ok: false,
        error: {
          code: "unknown_kind",
          message: `Unknown stream kind: ${msg.kind}`,
        },
      });
      return;
    }
    const paramsSchema = StreamParamsSchema[msg.kind as StreamKind];
    const parsed = paramsSchema.safeParse(msg.params);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      this.send({
        type: "response",
        id: msg.id,
        ok: false,
        error: {
          code: "bad_params",
          message: first?.message ?? "Invalid params",
        },
      });
      return;
    }

    const ctrl = new AbortController();
    this.subs.set(msg.id, ctrl);

    const emitter: StreamEmitter = {
      session: this.session,
      signal: ctrl.signal,
      emit: (payload) => {
        if (ctrl.signal.aborted) return;
        this.send({ type: "event", id: msg.id, payload });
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
        this.send({
          type: "response",
          id: msg.id,
          ok: false,
          error: { code, message },
        });
      },
    };

    Promise.resolve(
      (handler as StreamHandler<unknown>)(parsed.data, emitter),
    ).catch((err) => {
      log.error("stream handler threw", err, {
        streamKind: msg.kind,
        subscriptionId: msg.id,
      });
      const message = err instanceof Error ? err.message : String(err);
      // `emitter.error` ends up calling `this.send`, which can itself
      // throw when the underlying socket is already closed (the most
      // common shape we see in prod: handler rejection arrives just
      // after the client disconnects). Without this guard the secondary
      // failure becomes an unhandled rejection.
      try {
        emitter.error("handler_threw", message);
      } catch (sendErr) {
        log.warn("failed to deliver handler-threw to client", {
          streamKind: msg.kind,
          subscriptionId: msg.id,
          reason: sendErr instanceof Error ? sendErr.message : String(sendErr),
        });
      }
    });
  }

  cancelStream(id: string): void {
    const ctrl = this.subs.get(id);
    if (!ctrl) return;
    ctrl.abort();
    this.subs.delete(id);
    this.send({ type: "end", id, reason: "unsubscribed" });
  }

  cancelAll(): void {
    for (const ctrl of this.subs.values()) ctrl.abort();
    this.subs.clear();
  }

  async runRequest(msg: RequestMessage): Promise<void> {
    const handler = getActionHandler(msg.action);
    if (!handler) {
      this.send({
        type: "response",
        id: msg.id,
        ok: false,
        error: {
          code: "unknown_action",
          message: `Unknown action: ${msg.action}`,
        },
      });
      return;
    }
    const paramsSchema = ActionParamsSchema[msg.action as ActionKind];
    const parsed = paramsSchema.safeParse(msg.params);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      this.send({
        type: "response",
        id: msg.id,
        ok: false,
        error: {
          code: "bad_params",
          message: first?.message ?? "Invalid params",
        },
      });
      return;
    }
    try {
      const data = await (handler as ActionHandler<unknown, unknown>)(
        parsed.data,
        { session: this.session },
      );
      this.send({ type: "response", id: msg.id, ok: true, data });
    } catch (err) {
      const code = errorCode(err);
      const message = err instanceof Error ? err.message : String(err);
      this.send({
        type: "response",
        id: msg.id,
        ok: false,
        error: { code, message },
      });
    }
  }
}

function errorCode(err: unknown): string {
  if (
    typeof err === "object" &&
    err !== null &&
    typeof (err as { code?: unknown }).code === "string"
  ) {
    return (err as { code: string }).code;
  }
  return "internal";
}
