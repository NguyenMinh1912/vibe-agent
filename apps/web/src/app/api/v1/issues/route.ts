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
import { assertCanAccessProject } from "@/server/auth/access";
import { createIssue, listIssues } from "@/server/issues";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const q = parseQuery(req, ListIssuesQuerySchema);
  await assertCanAccessProject(
    session.user.id,
    session.user.role,
    q.projectId,
    "view",
  );
  const { items, total, page, pageSize } = await listIssues(q);
  return ok(items, { meta: { page, pageSize, total } });
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateIssueSchema);
  await assertCanAccessProject(
    session.user.id,
    session.user.role,
    input.projectId,
    "edit",
  );
  const issue = await createIssue(input, session.user.id);
  return created(issue);
});
