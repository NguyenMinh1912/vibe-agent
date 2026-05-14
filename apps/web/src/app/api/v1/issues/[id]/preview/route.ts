import {
  handler,
  noContent,
  ok,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessIssue } from "@/server/auth/access";
import { getHostClientForUser, withHostClient } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(auth.user.id, auth.user.role, issueId, "view");
  const host = await getHostClientForUser(auth.user.id);
  const session = await withHostClient(host, () =>
    host.findActivePreviewSession(issueId),
  );
  return ok(session);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(auth.user.id, auth.user.role, issueId, "edit");
  const host = await getHostClientForUser(auth.user.id);
  const session = await withHostClient(host, () =>
    host.startOrRestartPreviewSession(issueId),
  );
  return ok(session);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(auth.user.id, auth.user.role, issueId, "edit");
  const host = await getHostClientForUser(auth.user.id);
  await withHostClient(host, () => host.stopPreviewSession(issueId));
  return noContent();
});
