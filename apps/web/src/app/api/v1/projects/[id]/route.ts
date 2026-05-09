import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { UpdateProjectSchema } from "@/lib/validations/project-schema";
import { deleteProject, getProjectById, updateProject } from "@/server/projects";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const project = await getProjectById(id);
  return ok(project);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const patch = await parseJson(req, UpdateProjectSchema);
  const project = await updateProject(id, patch);
  return ok(project);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await deleteProject(id);
  return noContent();
});
