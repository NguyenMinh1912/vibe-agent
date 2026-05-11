import "server-only";

import { randomUUID } from "node:crypto";

import {
  AGENT_CLOSE_GOING_AWAY,
  AGENT_CLOSE_SUPERSEDED,
  AGENT_CLOSE_TOKEN_REVOKED,
  AgentLinkServerFrameSchema,
  PROTOCOL_VERSION,
  type AgentHelloFrame,
  type AgentRpcCallFrame,
  type AgentStreamCloseFrame,
  type AgentStreamOpenFrame,
} from "@vibe/host-protocol";
import { WebSocket } from "ws";

export class HostDisconnectedError extends Error {
  readonly code = "host_disconnected" as const;
  constructor(hostId: string, reason: string) {
    super(`host ${hostId} disconnected: ${reason}`);
  }
}

export class HostRpcError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class HostRpcTimeoutError extends Error {
  readonly code = "host_rpc_timeout" as const;
  constructor(method: string, timeoutMs: number) {
    super(`host RPC ${method} timed out after ${timeoutMs}ms`);
  }
}

type Pending = {
  method: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
};

/**
 * Subscription state for an open stream — a buffered async-iterator
 * bridge that `openStream()` returns and the WS message handler
 * pushes chunks into.
 */
type Subscription = {
  buffer: unknown[];
  waiter: ((value: IteratorResult<unknown>) => void) | null;
  closed: boolean;
  error: Error | null;
};

const DEFAULT_RPC_TIMEOUT_MS = 30_000;

/**
 * One live host agent. Wraps the WS connection with an RPC bridge:
 * callers send `rpc-call` frames keyed by a fresh id and await the
 * matching `rpc-result`. Closing the connection rejects every pending
 * call so HTTP handlers never hang on a dead host.
 *
 * Instances are owned by the registry — don't construct one directly.
 */
export class OpenHostConnection {
  private readonly pending = new Map<string, Pending>();
  private readonly subscriptions = new Map<string, Subscription>();
  private closed = false;

  constructor(
    readonly hostId: string,
    readonly hello: AgentHelloFrame,
    private readonly ws: WebSocket,
    private readonly onClose: (reason: string) => void,
  ) {}

  /** True if the WS is still open and accepting RPCs. */
  get isOpen(): boolean {
    return !this.closed && this.ws.readyState === WebSocket.OPEN;
  }

  /**
   * True once `close()` has been called on this instance — i.e. the
   * disconnect was initiated locally (supersede, token revoke, server
   * shutdown). Remote-initiated WS closes leave this `false` until the
   * close handler calls `close()` itself, so it's the correct signal for
   * "do we still owe a `markHostDisconnected` DB write?".
   */
  get isClosedLocally(): boolean {
    return this.closed;
  }

  async callRpc<T = unknown>(
    method: string,
    params?: unknown,
    opts: { timeoutMs?: number } = {},
  ): Promise<T> {
    if (!this.isOpen) {
      throw new HostDisconnectedError(this.hostId, "ws not open");
    }
    const id = randomUUID();
    const timeoutMs = opts.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
    const frame: AgentRpcCallFrame = {
      type: "rpc-call",
      id,
      method,
      params: params ?? null,
    };
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new HostRpcTimeoutError(method, timeoutMs));
      }, timeoutMs);
      this.pending.set(id, {
        method,
        // `resolve` here narrows from unknown → T at the call site; the
        // result frame is opaque on the wire so the cast is the only
        // thing TypeScript can know.
        resolve: (v) => resolve(v as T),
        reject,
        timer,
      });
      try {
        this.ws.send(JSON.stringify(frame));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(
          err instanceof Error
            ? err
            : new Error(`failed to send rpc-call: ${String(err)}`),
        );
      }
    });
  }

  /**
   * Dispatch one already-parsed `AgentLinkServerFrame` from the host.
   * Called by the WS server attach handler — not part of the public
   * RPC surface.
   */
  handleFrame(frame: unknown): void {
    const parsed = AgentLinkServerFrameSchema.safeParse(frame);
    if (!parsed.success) {
      // Bad frames are dropped silently — sending them back would just
      // amplify garbage. The host's tests should catch this.
      return;
    }
    const f = parsed.data;
    switch (f.type) {
      case "rpc-result": {
        const pending = this.pending.get(f.id);
        if (!pending) return;
        this.pending.delete(f.id);
        clearTimeout(pending.timer);
        if (f.ok) {
          pending.resolve(f.result);
        } else {
          pending.reject(new HostRpcError(f.error.code, f.error.message));
        }
        return;
      }
      case "stream-chunk": {
        this.deliverToSubscription(f.id, { kind: "chunk", payload: f.payload });
        return;
      }
      case "stream-end": {
        this.deliverToSubscription(f.id, { kind: "end" });
        return;
      }
      case "stream-error": {
        this.deliverToSubscription(f.id, {
          kind: "error",
          error: new HostRpcError(f.code, f.message),
        });
        return;
      }
      // `hello` is consumed by the attach handler before this method
      // ever runs; ignore any duplicates here.
      default:
        return;
    }
  }

  /**
   * Open a server-pushed stream on the host. Returns an `AsyncIterable`
   * of payloads; the iterator stops cleanly on stream-end and rethrows
   * the host's typed error on stream-error.
   *
   * When `signal` aborts the iterator returns and the host is notified
   * via a `stream-close` frame so it can tear down child processes /
   * file watchers / event listeners. Disconnect of the underlying WS
   * closes every open subscription with `HostDisconnectedError`.
   */
  openStream(
    kind: string,
    params: Record<string, unknown> | undefined,
    signal: AbortSignal,
  ): AsyncIterable<unknown> {
    if (!this.isOpen) {
      throw new HostDisconnectedError(this.hostId, "ws not open");
    }
    const id = randomUUID();
    const sub: Subscription = {
      buffer: [],
      waiter: null,
      closed: false,
      error: null,
    };
    this.subscriptions.set(id, sub);

    const sendClose = (): void => {
      const frame: AgentStreamCloseFrame = { type: "stream-close", id };
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify(frame));
        }
      } catch {
        // best-effort
      }
    };

    const onAbort = () => {
      if (!sub.closed) {
        sub.closed = true;
        const waiter = sub.waiter;
        sub.waiter = null;
        this.subscriptions.delete(id);
        sendClose();
        if (waiter) waiter({ value: undefined, done: true });
      }
    };
    if (signal.aborted) {
      // Already aborted before we sent stream-open — return an empty
      // iterator without touching the wire.
      sub.closed = true;
      this.subscriptions.delete(id);
      return emptyAsyncIterable();
    }
    signal.addEventListener("abort", onAbort, { once: true });

    const openFrame: AgentStreamOpenFrame = {
      type: "stream-open",
      id,
      kind,
      params,
    };
    try {
      this.ws.send(JSON.stringify(openFrame));
    } catch (err) {
      sub.closed = true;
      this.subscriptions.delete(id);
      signal.removeEventListener("abort", onAbort);
      throw err instanceof Error
        ? err
        : new Error(`failed to send stream-open: ${String(err)}`);
    }

    return makeStreamIterable(sub, () => {
      signal.removeEventListener("abort", onAbort);
    });
  }

  private deliverToSubscription(
    id: string,
    msg:
      | { kind: "chunk"; payload: unknown }
      | { kind: "end" }
      | { kind: "error"; error: Error },
  ): void {
    const sub = this.subscriptions.get(id);
    if (!sub || sub.closed) return;
    if (msg.kind === "chunk") {
      const waiter = sub.waiter;
      sub.waiter = null;
      if (waiter) waiter({ value: msg.payload, done: false });
      else sub.buffer.push(msg.payload);
      return;
    }
    sub.closed = true;
    this.subscriptions.delete(id);
    if (msg.kind === "error") sub.error = msg.error;
    const waiter = sub.waiter;
    sub.waiter = null;
    if (waiter) {
      if (sub.error) {
        // The iterator rejects on next call, but a pending `next()`
        // resolved with `done:true` is the only way to wake it. We
        // park the error and check it inside the iterator.
        waiter({ value: undefined, done: true });
      } else {
        waiter({ value: undefined, done: true });
      }
    }
  }

  /** Mark closed, reject all pending RPCs, close the underlying WS. */
  close(code: number, reason: string): void {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new HostDisconnectedError(this.hostId, reason));
    }
    this.pending.clear();
    const disconnectErr = new HostDisconnectedError(this.hostId, reason);
    for (const sub of this.subscriptions.values()) {
      if (sub.closed) continue;
      sub.closed = true;
      sub.error = disconnectErr;
      const waiter = sub.waiter;
      sub.waiter = null;
      if (waiter) waiter({ value: undefined, done: true });
    }
    this.subscriptions.clear();
    try {
      if (
        this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING
      ) {
        this.ws.close(code, reason);
      }
    } catch {
      // best-effort; the close listener will fire either way
    }
    this.onClose(reason);
  }
}

function makeStreamIterable(
  sub: Subscription,
  cleanup: () => void,
): AsyncIterable<unknown> {
  const iter: AsyncIterator<unknown> = {
    async next() {
      if (sub.buffer.length > 0) {
        return { value: sub.buffer.shift(), done: false };
      }
      if (sub.closed) {
        cleanup();
        if (sub.error) throw sub.error;
        return { value: undefined, done: true };
      }
      const result = await new Promise<IteratorResult<unknown>>((resolve) => {
        sub.waiter = resolve;
      });
      if (result.done && sub.error) {
        cleanup();
        throw sub.error;
      }
      if (result.done) cleanup();
      return result;
    },
    async return() {
      sub.closed = true;
      cleanup();
      return { value: undefined, done: true };
    },
  };
  return { [Symbol.asyncIterator]: () => iter };
}

function emptyAsyncIterable(): AsyncIterable<unknown> {
  return {
    [Symbol.asyncIterator](): AsyncIterator<unknown> {
      return {
        next: async () => ({ value: undefined, done: true }),
      };
    },
  };
}

/**
 * Process-singleton registry of live host agents, keyed by host id.
 *
 * For v1 every web replica owns its own map; calls from a replica that
 * didn't accept a given host's WS will see `undefined`. Designed so the
 * impl can later be swapped for one that forwards over Redis pub/sub
 * (multi-replica) without touching call sites.
 */
class InMemoryHostConnectionRegistry {
  private readonly byHostId = new Map<string, OpenHostConnection>();

  get(hostId: string): OpenHostConnection | undefined {
    const conn = this.byHostId.get(hostId);
    if (!conn) return undefined;
    if (!conn.isOpen) {
      this.byHostId.delete(hostId);
      return undefined;
    }
    return conn;
  }

  /**
   * Claim the slot for `hostId`. If another connection is already there
   * it gets evicted with `AGENT_CLOSE_SUPERSEDED` so the new one takes
   * over — same identity, single connection, last write wins.
   */
  claim(
    hostId: string,
    hello: AgentHelloFrame,
    ws: WebSocket,
  ): OpenHostConnection {
    const existing = this.byHostId.get(hostId);
    if (existing) {
      existing.close(AGENT_CLOSE_SUPERSEDED, "superseded by new connection");
    }
    const conn = new OpenHostConnection(hostId, hello, ws, () => {
      // Only remove if we're still the active connection. A late
      // close-event from a superseded connection must not unregister the
      // replacement.
      if (this.byHostId.get(hostId) === conn) {
        this.byHostId.delete(hostId);
      }
    });
    this.byHostId.set(hostId, conn);
    return conn;
  }

  /** Used by token rotation / host deletion to kick a live connection. */
  revoke(hostId: string): void {
    const conn = this.byHostId.get(hostId);
    if (!conn) return;
    conn.close(AGENT_CLOSE_TOKEN_REVOKED, "token revoked");
  }

  /** Shutdown hook — politely close every connection on SIGTERM etc. */
  closeAll(reason: string): void {
    for (const conn of this.byHostId.values()) {
      conn.close(AGENT_CLOSE_GOING_AWAY, reason);
    }
    this.byHostId.clear();
  }
}

// Pin the registry to `globalThis` so it survives across module
// duplication. In dev, the custom server (`apps/web/server.ts`, loaded
// by tsx) and Next.js's compiled route bundles use separate module
// resolvers — without this, each gets its own `registry` instance,
// the WS server populates one map while RPC routes look up another,
// and every call fails with "Host is not connected" even though the
// host's WebSocket is actually live. Production single-loader builds
// don't hit this, but the global cache costs nothing there.
const REGISTRY_SYMBOL = Symbol.for(
  "vibe.host-agent.connectionRegistry",
);
type GlobalWithRegistry = {
  [REGISTRY_SYMBOL]?: InMemoryHostConnectionRegistry;
};

export function getHostConnectionRegistry(): InMemoryHostConnectionRegistry {
  const g = globalThis as GlobalWithRegistry;
  if (!g[REGISTRY_SYMBOL]) {
    g[REGISTRY_SYMBOL] = new InMemoryHostConnectionRegistry();
  }
  return g[REGISTRY_SYMBOL];
}

export { PROTOCOL_VERSION };
