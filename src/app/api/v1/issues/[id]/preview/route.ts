import {
  created,
  handler,
  noContent,
  ok,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import {
  findActivePreviewSession,
  startSession,
  stopSession,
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

  const existing = await findActivePreviewSession(issueId);
  if (existing) {
    await stopSession(existing.id).catch(() => undefined);
  }

  const session = await startSession({ issueId, kind: "preview" });
  return created(session);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  const existing = await findActivePreviewSession(issueId);
  if (existing) {
    await stopSession(existing.id);
  }
  return noContent();
});
