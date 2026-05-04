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
import {
  createIssueType,
  listIssueTypes,
} from "@/server/issue-types";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const types = await listIssueTypes(id);
  return ok(types);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreateIssueTypeSchema);
  const issueType = await createIssueType(id, input);
  return created(issueType);
});
