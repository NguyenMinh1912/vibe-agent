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
import { createIssueView, listIssueViews } from "@/server/issue-views";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const views = await listIssueViews(id);
  return ok(views);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreateIssueViewSchema);
  const view = await createIssueView(id, input);
  return created(view);
});
