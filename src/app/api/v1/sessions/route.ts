import {
  created,
  handler,
  ok,
  parseJson,
  parseQuery,
  requireSession,
} from "@/lib/api";
import {
  CreateSessionSchema,
  ListSessionsQuerySchema,
} from "@/lib/validations/session-schema";
import { listSessionsByIssue, startSession } from "@/server/sessions";

export const GET = handler(async (req) => {
  await requireSession(req);
  const q = parseQuery(req, ListSessionsQuerySchema);
  const items = await listSessionsByIssue(q.issueId);
  return ok(items);
});

export const POST = handler(async (req) => {
  await requireSession(req);
  const input = await parseJson(req, CreateSessionSchema);
  const session = await startSession(input);
  return created(session);
});
