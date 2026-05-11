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
import {
  getHostClientForUser,
  getHostContextForUser,
  withHostClient,
  withHostContext,
} from "@/server/host";

export const GET = handler(async (req) => {
  const auth = await requireSession(req);
  const url = new URL(req.url);
  const issueId = url.searchParams.get("issueId");
  const host = await getHostClientForUser(auth.user.id);
  if (issueId) {
    const q = parseQuery(req, ListSessionsQuerySchema);
    const items = await withHostClient(host, () =>
      host.listSessionsByIssue(q.issueId),
    );
    return ok(items);
  }
  const items = await withHostClient(host, () => host.listAllSessions());
  return ok(items);
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateSessionSchema);
  // `withHostContext` (not the plain `withHostClient`) so the service
  // can read `currentHostId()` and stamp `sessions.host_id` on the
  // new row. Every later operation on this session routes back to the
  // same host via `getHostClientForSession`.
  const ctx = await getHostContextForUser(session.user.id);
  const result = await withHostContext(ctx, () => ctx.client.startSession(input));
  return created(result);
});
