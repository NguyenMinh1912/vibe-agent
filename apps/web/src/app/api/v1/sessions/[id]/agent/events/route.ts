import { handler, ok, parseParams, parseQuery, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import {
  ListAgentEventsQuerySchema,
  type AgentEventsPageDTO,
} from "@/lib/validations/session-schema";
import { assertCanAccessSession } from "@/server/auth/access";
import { getHostClientForSession, withHostClient } from "@/server/host";
import { getSessionById } from "@/server/sessions/session.service";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessSession(auth.user.id, auth.user.role, id, "view");
  const { limit, beforeSeq } = parseQuery(req, ListAgentEventsQuerySchema);

  // History + run-status are read out of the host that owns this
  // session's agent runtime. `isAgentRunning` would be wrong against
  // any other host — its in-process registry only sees runs on that
  // process.
  const host = await getHostClientForSession(id);
  const payload = await withHostClient(host, async (): Promise<AgentEventsPageDTO> => {
    const [{ events, hasMore }, session] = await Promise.all([
      host.getAgentHistoryPage(id, limit, beforeSeq),
      getSessionById(id),
    ]);
    const runStatus = host.isAgentRunning(id)
      ? "running"
      : session.agentRunStatus;
    return { events, hasMore, runStatus };
  });
  return ok(payload);
});
