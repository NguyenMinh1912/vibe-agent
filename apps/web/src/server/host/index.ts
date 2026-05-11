import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { sessions } from "@/lib/db/schema/sessions";
import { findUserById } from "@/server/auth/user.repository";

import { currentHostClient, type HostContext } from "./context";
import { createHttpHostClient } from "./http";
import { inProcessHostClient } from "./in-process";
import type { HostClient } from "./protocol";
import { createWsRpcHostClient } from "./ws-rpc";

export type { HostClient } from "./protocol";
export type { HostContext } from "./context";
export {
  currentHostClient,
  currentHostId,
  withHostClient,
  withHostContext,
} from "./context";

let cached: HostClient | null = null;
const wsRpcByHost = new Map<string, HostClient>();

/**
 * Resolve the host client to use for this process.
 *
 * Resolution order:
 * 1. Explicit `hostId` argument — route through the agent's WebSocket
 *    for that host. Methods not yet ported to WS-RPC fall through to
 *    the in-process impl, so a partially-ported host stays usable.
 * 2. AsyncLocalStorage scope (set by `withHostContext` in a route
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
  const ctx = await getHostContextForUser(userId);
  return ctx.client;
}

/**
 * Like {@link getHostClientForUser} but returns the hostId alongside
 * the client. Pair with `withHostContext` so services downstream can
 * read `currentHostId()` to stamp DB rows that need to remember
 * which host owns their state (e.g. `sessions.host_id`).
 */
export async function getHostContextForUser(
  userId: string,
): Promise<HostContext> {
  const user = await findUserById(userId);
  const hostId = user?.activeHostId ?? null;
  return { client: getHostClient(hostId), hostId };
}

/**
 * Resolve the host client to use for operations targeting an existing
 * session (cancel, stop, sendInput, agent events, …). Sessions are
 * sticky to the host they were started on — switching the user's
 * `active_host_id` does NOT move a running session, so these routes
 * have to look up `sessions.host_id` instead of using the user's
 * currently-selected host.
 *
 * Returns the legacy/in-process client when `host_id` is null (old
 * sessions, or sessions started before any host was registered).
 */
export async function getHostClientForSession(
  sessionId: string,
): Promise<HostClient> {
  const [row] = await db
    .select({ hostId: sessions.hostId })
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .limit(1);
  return getHostClient(row?.hostId ?? null);
}

/**
 * As {@link getHostClientForSession}, but also exposes the resolved
 * hostId so callers can pass a complete `HostContext` to
 * `withHostContext` if any downstream code needs to stamp a related
 * row (e.g. global terminals tied to the same host as a session).
 */
export async function getHostContextForSession(
  sessionId: string,
): Promise<HostContext> {
  const [row] = await db
    .select({ hostId: sessions.hostId })
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .limit(1);
  const hostId = row?.hostId ?? null;
  return { client: getHostClient(hostId), hostId };
}
