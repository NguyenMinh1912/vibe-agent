import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getHostClientForSession, withHostClient } from "@/server/host";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  // Existing-session ops route by `sessions.host_id`, not the user's
  // active host — the session is sticky to the machine it was started
  // on. If the host is gone the WS-RPC adapter throws a typed error.
  const host = await getHostClientForSession(id);
  const session = await withHostClient(host, () => host.stopSession(id));
  return ok(session);
});
