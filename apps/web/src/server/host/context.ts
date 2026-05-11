import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import type { HostClient } from "./protocol";

/**
 * The HostClient + hostId pair held in AsyncLocalStorage for the
 * duration of a request. `hostId` is null when no registered host is
 * targeted (legacy / in-process path) — services that record the host
 * a session is bound to need both bits.
 */
export type HostContext = {
  client: HostClient;
  hostId: string | null;
};

const storage = new AsyncLocalStorage<HostContext>();

/**
 * Run `fn` with `ctx` set as the ambient HostContext. Every call to
 * `getHostClient()` inside the scope returns `ctx.client`, and
 * `currentHostId()` returns `ctx.hostId`. Returns whatever `fn` does.
 */
export function withHostContext<T>(
  ctx: HostContext,
  fn: () => Promise<T> | T,
): Promise<T> | T {
  return storage.run(ctx, fn);
}

/**
 * Backwards-compat sugar — wraps `client` with `hostId: null`. Use
 * `withHostContext` when the caller has a registered hostId to
 * record (so session-creation paths can stamp `sessions.host_id`).
 */
export function withHostClient<T>(
  client: HostClient,
  fn: () => Promise<T> | T,
): Promise<T> | T {
  return withHostContext({ client, hostId: null }, fn);
}

/** Returns the ambient HostClient if any. */
export function currentHostClient(): HostClient | undefined {
  return storage.getStore()?.client;
}

/**
 * Returns the registered host id for the ambient scope. `null` means
 * the scope is bound to the legacy/in-process path; `undefined` means
 * there's no ambient scope at all (background task, init code).
 */
export function currentHostId(): string | null | undefined {
  const store = storage.getStore();
  return store ? store.hostId : undefined;
}
