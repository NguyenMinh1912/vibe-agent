import { handler, noContent, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessSession } from "@/server/auth/access";
import { getHostClientForSession, withHostClient } from "@/server/host";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessSession(auth.user.id, auth.user.role, id, "edit");
  // Session-scoped: route to the host the session was started on,
  // not the user's currently-active host.
  const host = await getHostClientForSession(id);
  await withHostClient(host, () => host.cancelAgentRun(id));
  return noContent();
});
