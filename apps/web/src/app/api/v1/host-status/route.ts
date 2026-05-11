import { ApiError, handler, ok, requireSession } from "@/lib/api";
import { getHostClient } from "@/server/host";
import { getHostConnectionRegistry } from "@/server/host-agent/registry";

/**
 * Health check for whichever HostClient is configured.
 *
 * - Default (`?hostId` absent): in-process stub, proving the
 *   indirection layer is wired.
 * - With `?hostId=…`: round-trips a `health` RPC over the agent-link
 *   WS — proves the named host is currently connected and serving
 *   RPCs.
 */
export const GET = handler(async (req) => {
  await requireSession(req);

  const hostId = new URL(req.url).searchParams.get("hostId");
  if (hostId) {
    const conn = getHostConnectionRegistry().get(hostId);
    if (!conn) {
      throw ApiError.notFound(
        `host ${hostId} is not currently connected to this server`,
      );
    }
    const result = await conn.callRpc("health");
    return ok(result);
  }

  const result = await getHostClient().health();
  return ok(result);
});
