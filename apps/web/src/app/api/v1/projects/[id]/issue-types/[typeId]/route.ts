import { z } from "zod";

import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { UpdateIssueTypeSchema } from "@/lib/validations/issue-type-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import {
  deleteIssueType,
  updateIssueType,
} from "@/server/issue-types";

const TypeParamsSchema = z.object({
  id: z.string().uuid(),
  typeId: z.string().uuid(),
});

export const PATCH = handler<{ id: string; typeId: string }>(
  async (req, ctx) => {
    const session = await requireSession(req);
    const { id, typeId } = parseParams(await ctx.params, TypeParamsSchema);
    await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
    const patch = await parseJson(req, UpdateIssueTypeSchema);
    const issueType = await updateIssueType(typeId, patch);
    return ok(issueType);
  },
);

export const DELETE = handler<{ id: string; typeId: string }>(
  async (req, ctx) => {
    const session = await requireSession(req);
    const { id, typeId } = parseParams(await ctx.params, TypeParamsSchema);
    await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
    await deleteIssueType(typeId);
    return noContent();
  },
);
