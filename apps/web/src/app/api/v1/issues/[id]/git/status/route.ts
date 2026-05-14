import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessIssue } from "@/server/auth/access";
import { getHostClientForUser, withHostClient } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(auth.user.id, auth.user.role, id, "view");
  const host = await getHostClientForUser(auth.user.id);
  const status = await withHostClient(host, () => host.getScmStatus(id));
  return ok(status);
});
