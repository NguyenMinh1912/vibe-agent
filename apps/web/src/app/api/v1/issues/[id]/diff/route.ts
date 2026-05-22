import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessIssue } from "@/server/auth/access";
import { getHostClientForUser } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, id, "view");

  // Optional ?commits=sha1,sha2 to scope the diff to specific commits.
  const url = new URL(req.url);
  const commitsParam = url.searchParams.get("commits");
  const commits = commitsParam
    ? commitsParam.split(",").map((s) => s.trim()).filter(Boolean)
    : undefined;

  const host = await getHostClientForUser(session.user.id);
  const diff = await host.getIssueDiff(id, commits);
  return ok(diff);
});
