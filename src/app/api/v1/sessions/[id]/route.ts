import { handler, noContent, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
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
  await deleteSession(id);
  return noContent();
});
