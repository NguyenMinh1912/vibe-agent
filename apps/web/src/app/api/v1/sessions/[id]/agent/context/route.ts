import type { AgentContextUsageResponse } from "@vibe/host-protocol";

import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessSession } from "@/server/auth/access";
import { getHostClientForSession, withHostClient } from "@/server/host";

/**
 * Returns the SDK's live `/context` breakdown for a session — the
 * same data Claude Code's `/context` slash command displays. When the
 * session has no live agent run, returns `{ status: "stopped" }` so
 * the UI can keep the event-derived summary it already shows.
 */
export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessSession(auth.user.id, auth.user.role, id, "view");

  const host = await getHostClientForSession(id);
  const payload = await withHostClient(
    host,
    async (): Promise<AgentContextUsageResponse> =>
      host.getAgentContextUsage(id),
  );
  return ok(payload);
});
