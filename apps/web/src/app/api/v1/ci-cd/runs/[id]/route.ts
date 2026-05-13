import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { CicdRunIdParamsSchema } from "@/lib/validations/ci-cd-schema";
import { getRun } from "@/server/ci-cd";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdRunIdParamsSchema);
  const run = await getRun(id);
  return ok(run);
});
