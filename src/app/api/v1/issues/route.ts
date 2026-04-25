import {
  created,
  handler,
  ok,
  parseJson,
  parseQuery,
  requireSession,
} from "@/lib/api";
import {
  CreateIssueSchema,
  ListIssuesQuerySchema,
} from "@/lib/validations/issue-schema";
import { createIssue, listIssues } from "@/server/issues";

export const GET = handler(async (req) => {
  await requireSession(req);
  const q = parseQuery(req, ListIssuesQuerySchema);
  const { items, total, page, pageSize } = await listIssues(q);
  return ok(items, { meta: { page, pageSize, total } });
});

export const POST = handler(async (req) => {
  await requireSession(req);
  const input = await parseJson(req, CreateIssueSchema);
  const issue = await createIssue(input);
  return created(issue);
});
