import { handler, noContent, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getHostClientForSession, withHostClient } from "@/server/host";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  // Resume targets the existing tmux session — route to its host.
  const host = await getHostClientForSession(id);
  await withHostClient(host, () => host.resumeAgentInTerminal(id));
  return noContent();
});
