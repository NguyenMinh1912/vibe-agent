import { handler, noContent, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getProjectById, openProjectInVSCode } from "@/server/projects";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const project = await getProjectById(id);
  await openProjectInVSCode(project.repoPath);
  return noContent();
});
