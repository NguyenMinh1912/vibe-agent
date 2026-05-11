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
import { getHostClientForUser, withHostClient } from "@/server/host";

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
  // Run startSession inside the user's HostClient scope. The service
  // layer calls getHostClient() internally for tmux / worktree / agent
  // ops; AsyncLocalStorage hands it the WS-RPC client tied to the
  // user's selected host instead of the legacy singleton.
  const host = await getHostClientForUser(session.user.id);
  const result = await withHostClient(host, () => host.startSession(input));
  return created(result);
});
