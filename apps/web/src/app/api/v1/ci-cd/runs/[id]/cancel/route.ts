import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { CicdRunIdParamsSchema } from "@/lib/validations/ci-cd-schema";
import { cancelRun } from "@/server/ci-cd";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdRunIdParamsSchema);
  const run = await cancelRun(id);
  return ok(run);
});
