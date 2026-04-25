import {
  handler,
  noContent,
  ok,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import {
  findActivePreviewSession,
  startOrRestartPreviewSession,
  stopPreviewSession,
} from "@/server/sessions";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  const session = await findActivePreviewSession(issueId);
  return ok(session);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  const session = await startOrRestartPreviewSession(issueId);
  return ok(session);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await stopPreviewSession(issueId);
  return noContent();
});
