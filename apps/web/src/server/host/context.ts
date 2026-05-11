import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import type { HostClient } from "./protocol";

/**
 * AsyncLocalStorage holding the HostClient the current request should
 * use. Route handlers stash the per-user client here and any code
 * reachable from `await`s inside that scope (services, repositories,
 * deep helper chains) picks it up via `getHostClient()` without
 * needing the client threaded through every signature.
 *
 * Background tasks that outlive the request leave this scope, so they
 * fall back to the legacy/in-process singleton — which is the correct
 * behaviour today (the agent runtime owns its own host context once a
 * session is started).
 */
const storage = new AsyncLocalStorage<HostClient>();

/**
 * Run `fn` with `client` set as the ambient HostClient. Every call
 * to `getHostClient()` inside the scope returns `client`. Returns
 * whatever `fn` returns.
 */
export function withHostClient<T>(
  client: HostClient,
  fn: () => Promise<T> | T,
): Promise<T> | T {
  return storage.run(client, fn);
}

/** Returns the ambient HostClient if any. */
export function currentHostClient(): HostClient | undefined {
  return storage.getStore();
}
