import { handler, ok, requireSession } from "@/lib/api";
import { getHostClient } from "@/server/host";

/**
 * Round-trips a health check through whichever HostClient is configured.
 *
 * - Without `HOST_SERVICE_URL` set: returns the in-process health stub,
 *   proving the indirection layer is in place.
 * - With `HOST_SERVICE_URL` set: actually hits the host service over HTTP,
 *   proving the cross-process boundary is wired.
 */
export const GET = handler(async (req) => {
  await requireSession(req);
  const result = await getHostClient().health();
  return ok(result);
});
