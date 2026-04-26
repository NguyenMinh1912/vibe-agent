import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getIssueDiff } from "@/server/issues/diff";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const diff = await getIssueDiff(id);
  return ok(diff);
});
