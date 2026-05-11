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
    if (f.type !== "rpc-result") {
      // `hello` is consumed by the attach handler before this method
      // ever runs; any other type-tag means a protocol mismatch we
      // can't recover from here.
      return;
    }
    const pending = this.pending.get(f.id);
    if (!pending) return;
    this.pending.delete(f.id);
    clearTimeout(pending.timer);
    if (f.ok) {
      pending.resolve(f.result);
    } else {
      pending.reject(new HostRpcError(f.error.code, f.error.message));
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

let registry: InMemoryHostConnectionRegistry | null = null;

export function getHostConnectionRegistry(): InMemoryHostConnectionRegistry {
  if (!registry) registry = new InMemoryHostConnectionRegistry();
  return registry;
}

export { PROTOCOL_VERSION };
