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
import { assertCanAccessProject } from "@/server/auth/access";
import { deleteProject, getProjectById, updateProject } from "@/server/projects";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "view");
  const project = await getProjectById(id);
  return ok(project);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
  const patch = await parseJson(req, UpdateProjectSchema);
  const project = await updateProject(id, patch);
  return ok(project);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "admin");
  await deleteProject(id);
  return noContent();
});
