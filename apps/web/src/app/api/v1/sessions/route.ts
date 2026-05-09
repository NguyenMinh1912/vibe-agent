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
import { getHostClient } from "@/server/host";

export const GET = handler(async (req) => {
  await requireSession(req);
  const url = new URL(req.url);
  const issueId = url.searchParams.get("issueId");
  const host = getHostClient();
  if (issueId) {
    const q = parseQuery(req, ListSessionsQuerySchema);
    const items = await host.listSessionsByIssue(q.issueId);
    return ok(items);
  }
  const items = await host.listAllSessions();
  return ok(items);
});

export const POST = handler(async (req) => {
  await requireSession(req);
  const input = await parseJson(req, CreateSessionSchema);
  const session = await getHostClient().startSession(input);
  return created(session);
});
