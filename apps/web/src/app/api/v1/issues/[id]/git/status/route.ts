import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getHostClient } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const status = await getHostClient().getScmStatus(id);
  return ok(status);
});
