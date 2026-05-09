import {
  handler,
  noContent,
  ok,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import {
  findProjectPreviewTerminal,
  startOrRestartProjectPreview,
  stopProjectPreview,
} from "@/server/projects";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id: projectId } = parseParams(await ctx.params, IdSchema);
  const term = await findProjectPreviewTerminal(session.user.id, projectId);
  return ok(term);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id: projectId } = parseParams(await ctx.params, IdSchema);
  const term = await startOrRestartProjectPreview(session.user.id, projectId);
  return ok(term);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id: projectId } = parseParams(await ctx.params, IdSchema);
  await stopProjectPreview(session.user.id, projectId);
  return noContent();
});
