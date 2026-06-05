import "server-only";

import { eq } from "drizzle-orm";

import { env } from "@/config/env";
import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { sessions } from "@/lib/db/schema/sessions";
import { findUserById } from "@/server/auth/user.repository";
import { findAccessibleHost } from "@/server/hosts/host.repository";

import { currentHostClient, type HostContext } from "./context";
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
 * 3. In-process — direct delegation to `src/server/*` modules.
 *    Used in dev when web and host are co-located in the same node
 *    process; the agent-link is the only cross-process transport.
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

  return inProcessHostClient;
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
 *
 * Validates that the user actually has access to their `active_host_id`
 * (VIBE-169). A stale or hostile id — e.g. left over after the user
 * lost membership, or pointing at a host they were never on — is
 * treated as no selection at all. Without this check, the routing
 * layer would happily proxy filesystem calls to another user's host.
 */
export async function getHostContextForUser(
  userId: string,
): Promise<HostContext> {
  const user = await findUserById(userId);
  const requestedHostId = user?.activeHostId ?? null;
  let hostId: string | null = null;
  if (requestedHostId) {
    const accessible = await findAccessibleHost(userId, requestedHostId);
    if (accessible) hostId = requestedHostId;
  }
  return { client: getHostClient(hostId), hostId };
}

/**
 * Like {@link getHostContextForUser} but refuses to fall back to the
 * in-process client. Routes that expose raw host filesystem (folder
 * picker, create-folder) must use this so a user with no host —
 * or a user whose `active_host_id` they no longer have access to —
 * cannot accidentally browse the web server's filesystem (which in a
 * co-located dev setup is the host owner's machine). See VIBE-169.
 *
 * Throws a `BAD_REQUEST` with the stable message "HOST_NOT_CONFIGURED"
 * so the UI can branch on it and show the "configure a host first"
 * affordance.
 */
export async function getHostContextForUserStrict(
  userId: string,
): Promise<HostContext & { hostId: string }> {
  const ctx = await getHostContextForUser(userId);
  if (!ctx.hostId) {
    throw ApiError.badRequest(
      "HOST_NOT_CONFIGURED: select a host before performing this action",
    );
  }
  return { client: ctx.client, hostId: ctx.hostId };
}

/**
 * Resolve the host client for a route that needs real host-side access
 * (filesystem browse / create-folder). Prefers the user's selected host.
 *
 * When the user has no host configured, behaviour depends on the
 * deployment: a self-hosted / in-process install (`VIBE_IN_PROCESS_HOST`,
 * the install.sh default — VIBE-357) falls back to the in-process client
 * so the user never has to pair a host, because the web server's
 * filesystem IS their machine. A multi-tenant deployment leaves the flag
 * off and this throws `HOST_NOT_CONFIGURED`, preserving the VIBE-169
 * guarantee that users can't browse the web server's filesystem.
 */
export async function getHostClientForUserStrict(
  userId: string,
): Promise<HostClient> {
  const ctx = await getHostContextForUser(userId);
  if (ctx.hostId) return ctx.client;
  if (env.VIBE_IN_PROCESS_HOST) return inProcessHostClient;
  throw ApiError.badRequest(
    "HOST_NOT_CONFIGURED: select a host before performing this action",
  );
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
