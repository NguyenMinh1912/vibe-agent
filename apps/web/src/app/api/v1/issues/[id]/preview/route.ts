import {
  handler,
  noContent,
  ok,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getHostClient } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  const session = await getHostClient().findActivePreviewSession(issueId);
  return ok(session);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  const session = await getHostClient().startOrRestartPreviewSession(issueId);
  return ok(session);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await getHostClient().stopPreviewSession(issueId);
  return noContent();
});
