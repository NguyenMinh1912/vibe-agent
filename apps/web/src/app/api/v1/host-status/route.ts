import { ApiError, handler, ok, requireSession } from "@/lib/api";
import { getHostClient } from "@/server/host";
import { getHostConnectionRegistry } from "@/server/host-agent/registry";

/**
 * Round-trips a health check through whichever HostClient is configured.
 *
 * - Without `HOST_SERVICE_URL` set: returns the in-process health stub,
 *   proving the indirection layer is in place.
 * - With `HOST_SERVICE_URL` set: actually hits the host service over HTTP,
 *   proving the cross-process boundary is wired.
 * - With `?hostId=…`: routes through the VIBE-87 agent link instead —
 *   proves a registered host is connected and serving RPCs.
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
