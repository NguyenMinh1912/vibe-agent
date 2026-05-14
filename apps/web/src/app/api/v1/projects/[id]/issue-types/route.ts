import {
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { CreateIssueTypeSchema } from "@/lib/validations/issue-type-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import {
  createIssueType,
  listIssueTypes,
} from "@/server/issue-types";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "view");
  const types = await listIssueTypes(id);
  return ok(types);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
  const input = await parseJson(req, CreateIssueTypeSchema);
  const issueType = await createIssueType(id, input);
  return created(issueType);
});
