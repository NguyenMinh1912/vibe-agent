import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { UpdateIssueSchema } from "@/lib/validations/issue-schema";
import { assertCanAccessIssue } from "@/server/auth/access";
import { deleteIssue, getIssueById, updateIssue } from "@/server/issues";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, id, "view");
  const issue = await getIssueById(id);
  return ok(issue);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, id, "edit");
  const patch = await parseJson(req, UpdateIssueSchema);
  const issue = await updateIssue(id, patch, session.user.id);
  return ok(issue);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, id, "admin");
  await deleteIssue(id);
  return noContent();
});
