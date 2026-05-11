import { handler, noContent, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getHostClientForSession, withHostClient } from "@/server/host";
import { deleteSession, getSessionById } from "@/server/sessions";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const session = await getSessionById(id);
  return ok(session);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  // deleteSession calls stopSession which kills the session's tmux —
  // route the underlying tmux ops to the host this session is bound to.
  const host = await getHostClientForSession(id);
  await withHostClient(host, () => deleteSession(id));
  return noContent();
});
