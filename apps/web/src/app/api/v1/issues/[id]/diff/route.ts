import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getHostClientForUser } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const host = await getHostClientForUser(session.user.id);
  const diff = await host.getIssueDiff(id);
  return ok(diff);
});
