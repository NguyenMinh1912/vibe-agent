import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { CicdRunIdParamsSchema } from "@/lib/validations/ci-cd-schema";
import { assertCanAccessCicdRun } from "@/server/auth/access";
import { cancelRun } from "@/server/ci-cd";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdRunIdParamsSchema);
  await assertCanAccessCicdRun(session.user.id, session.user.role, id, "edit");
  const run = await cancelRun(id);
  return ok(run);
});
