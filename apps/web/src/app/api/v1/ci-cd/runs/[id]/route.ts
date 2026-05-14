import {
  handler,
  noContent,
  ok,
  parseParams,
  requireSession,
} from "@/lib/api";
import { CicdRunIdParamsSchema } from "@/lib/validations/ci-cd-schema";
import { assertCanAccessCicdRun } from "@/server/auth/access";
import { deleteRun, getRun } from "@/server/ci-cd";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdRunIdParamsSchema);
  await assertCanAccessCicdRun(session.user.id, session.user.role, id, "view");
  const run = await getRun(id);
  return ok(run);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdRunIdParamsSchema);
  await assertCanAccessCicdRun(session.user.id, session.user.role, id, "edit");
  await deleteRun(id);
  return noContent();
});
