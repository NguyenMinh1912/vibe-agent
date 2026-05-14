import { z } from "zod";

import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { UpdateIssueViewSchema } from "@/lib/validations/issue-view-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import { deleteIssueView, updateIssueView } from "@/server/issue-views";

const ViewParamsSchema = z.object({
  id: z.string().uuid(),
  viewId: z.string().uuid(),
});

export const PATCH = handler<{ id: string; viewId: string }>(
  async (req, ctx) => {
    const session = await requireSession(req);
    const { id, viewId } = parseParams(await ctx.params, ViewParamsSchema);
    await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
    const patch = await parseJson(req, UpdateIssueViewSchema);
    const view = await updateIssueView(viewId, patch);
    return ok(view);
  },
);

export const DELETE = handler<{ id: string; viewId: string }>(
  async (req, ctx) => {
    const session = await requireSession(req);
    const { id, viewId } = parseParams(await ctx.params, ViewParamsSchema);
    await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
    await deleteIssueView(viewId);
    return noContent();
  },
);
