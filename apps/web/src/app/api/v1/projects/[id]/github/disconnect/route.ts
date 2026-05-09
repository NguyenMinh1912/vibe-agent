import { handler, noContent, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { disconnectProject } from "@/server/projects";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await disconnectProject(id);
  return noContent();
});
