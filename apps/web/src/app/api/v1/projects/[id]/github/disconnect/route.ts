import { handler, noContent, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessProject } from "@/server/auth/access";
import { disconnectProject } from "@/server/projects";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
  await disconnectProject(id);
  return noContent();
});
