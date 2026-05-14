import {
  handler,
  noContent,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { ScmPathsSchema } from "@/lib/validations/scm-schema";
import { assertCanAccessIssue } from "@/server/auth/access";
import { getHostClientForUser, withHostClient } from "@/server/host";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(auth.user.id, auth.user.role, id, "edit");
  const { paths } = await parseJson(req, ScmPathsSchema);
  const host = await getHostClientForUser(auth.user.id);
  await withHostClient(host, () => host.scmDiscardChanges(id, paths));
  return noContent();
});
