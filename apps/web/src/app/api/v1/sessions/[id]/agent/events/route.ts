import { handler, ok, parseParams, parseQuery, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import {
  ListAgentEventsQuerySchema,
  type AgentEventsPageDTO,
} from "@/lib/validations/session-schema";
import { getHostClientForUser, withHostClient } from "@/server/host";
import { getSessionById } from "@/server/sessions/session.service";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const { limit, beforeSeq } = parseQuery(req, ListAgentEventsQuerySchema);

  const host = await getHostClientForUser(auth.user.id);
  const payload = await withHostClient(host, async (): Promise<AgentEventsPageDTO> => {
    const [{ events, hasMore }, session] = await Promise.all([
      host.getAgentHistoryPage(id, limit, beforeSeq),
      getSessionById(id),
    ]);
    // Surface the live run status so the client can render the badge
    // without a separate round-trip on the initial page load.
    const runStatus = host.isAgentRunning(id)
      ? "running"
      : session.agentRunStatus;
    return { events, hasMore, runStatus };
  });
  return ok(payload);
});
