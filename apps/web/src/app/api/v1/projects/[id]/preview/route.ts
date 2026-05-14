import {
  handler,
  noContent,
  ok,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessProject } from "@/server/auth/access";
import {
  findProjectPreviewTerminal,
  startOrRestartProjectPreview,
  stopProjectPreview,
} from "@/server/projects";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id: projectId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(
    session.user.id,
    session.user.role,
    projectId,
    "view",
  );
  const term = await findProjectPreviewTerminal(session.user.id, projectId);
  return ok(term);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id: projectId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(
    session.user.id,
    session.user.role,
    projectId,
    "edit",
  );
  const term = await startOrRestartProjectPreview(session.user.id, projectId);
  return ok(term);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id: projectId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(
    session.user.id,
    session.user.role,
    projectId,
    "edit",
  );
  await stopProjectPreview(session.user.id, projectId);
  return noContent();
});
