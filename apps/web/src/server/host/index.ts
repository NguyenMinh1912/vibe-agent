import "server-only";

import { findUserById } from "@/server/auth/user.repository";

import { createHttpHostClient } from "./http";
import { inProcessHostClient } from "./in-process";
import type { HostClient } from "./protocol";
import { createWsRpcHostClient } from "./ws-rpc";

export type { HostClient } from "./protocol";

let cached: HostClient | null = null;
const wsRpcByHost = new Map<string, HostClient>();

/**
 * Resolve the host client to use for this process.
 *
 * - With `hostId` (VIBE-87 path): route through the WebSocket the host
 *   agent opened to this web app. Methods not yet ported to the new
 *   transport fall through to the in-process impl, so a partially
 *   ported host stays usable during the M2 migration.
 * - Without `hostId`, when `HOST_SERVICE_URL` is set: cross to the
 *   legacy host HTTP service. Only methods listed in `http.ts` go over
 *   the wire; everything else stays in-process.
 * - Without `hostId`, otherwise: returns the in-process implementation
 *   that delegates to the existing server modules.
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
