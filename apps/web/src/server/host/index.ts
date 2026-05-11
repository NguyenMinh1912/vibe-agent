import "server-only";

import { findUserById } from "@/server/auth/user.repository";

import { currentHostClient } from "./context";
import { createHttpHostClient } from "./http";
import { inProcessHostClient } from "./in-process";
import type { HostClient } from "./protocol";
import { createWsRpcHostClient } from "./ws-rpc";

export type { HostClient } from "./protocol";
export { currentHostClient, withHostClient } from "./context";

let cached: HostClient | null = null;
const wsRpcByHost = new Map<string, HostClient>();

/**
 * Resolve the host client to use for this process.
 *
 * Resolution order:
 * 1. Explicit `hostId` argument — route through the agent's WebSocket
 *    for that host. Methods not yet ported to WS-RPC fall through to
 *    the in-process impl, so a partially-ported host stays usable.
 * 2. AsyncLocalStorage scope (set by `withHostClient` in a route
 *    handler) — return whatever client the request owner picked.
 *    Lets services like session.service stay signature-clean while
 *    still routing to the user's selected host.
 * 3. `HOST_SERVICE_URL` env — legacy cross-process HTTP path.
 * 4. In-process — direct delegation to `src/server/*` modules.
 */
export function getHostClient(hostId?: string | null): HostClient {
  if (hostId) {
    let client = wsRpcByHost.get(hostId);
    if (!client) {
      client = createWsRpcHostClient(hostId);
      wsRpcByHost.set(hostId, client);
    }
    return client;
  }

  const ambient = currentHostClient();
  if (ambient) return ambient;

  if (cached) return cached;

  const url = process.env.HOST_SERVICE_URL?.trim();
  if (!url) {
    cached = inProcessHostClient;
    return cached;
  }

  const token = process.env.HOST_SERVICE_TOKEN?.trim();
  if (!token) {
    throw new Error(
      "HOST_SERVICE_URL is set but HOST_SERVICE_TOKEN is missing — refusing " +
        "to call the host service unauthenticated",
    );
  }

  cached = createHttpHostClient({ baseUrl: url, token });
  return cached;
}

/**
 * Resolve the host client for an authenticated request. Looks up the
 * user's currently-selected host and routes through that when set;
 * falls back to the legacy/in-process client when no host is selected.
 *
 * Use this from route handlers that touch host-side state. Pulling the
 * `active_host_id` column from the DB each call is the cost of letting
 * users change hosts and have the next request immediately route to
 * the new one — the JWT can't carry it without invalidating sessions
 * on every switch.
 */
export async function getHostClientForUser(
  userId: string,
): Promise<HostClient> {
  const user = await findUserById(userId);
  return getHostClient(user?.activeHostId ?? null);
}
