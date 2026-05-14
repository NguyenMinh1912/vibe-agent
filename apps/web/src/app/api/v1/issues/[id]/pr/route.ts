import {
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { CreatePrSchema } from "@/lib/validations/issue-schema";
import { assertCanAccessIssue } from "@/server/auth/access";
import { getHostClientForUser } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, id, "view");
  const host = await getHostClientForUser(session.user.id);
  const pr = await host.getIssuePullRequest(id);
  return ok(pr);
});

// Async-accept handler. The PR job (git push + gh pr create + optional
// auto-commit) drains on a background promise so the request returns
// in <100ms even on slow networks. The UI listens to the issue stream
// (`issue.updated`) for the final `prUrl` or `prCreationError`.
export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, id, "edit");
  const input = await parseJson(req, CreatePrSchema);
  const host = await getHostClientForUser(session.user.id);
  const result = await host.createPullRequest(id, input);
  return ok(result, { status: 202 });
});
