import {
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { CreateIssueViewSchema } from "@/lib/validations/issue-view-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import { createIssueView, listIssueViews } from "@/server/issue-views";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "view");
  const views = await listIssueViews(id);
  return ok(views);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
  const input = await parseJson(req, CreateIssueViewSchema);
  const view = await createIssueView(id, input);
  return created(view);
});
