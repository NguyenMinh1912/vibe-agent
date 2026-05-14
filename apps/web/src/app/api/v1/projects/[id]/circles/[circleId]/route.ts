import { z } from "zod";

import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { UpdateIssueCircleSchema } from "@/lib/validations/issue-circle-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import {
  deleteIssueCircle,
  getIssueCircleById,
  updateIssueCircle,
} from "@/server/issue-circles";

const CircleParamsSchema = z.object({
  id: z.string().uuid(),
  circleId: z.string().uuid(),
});

export const GET = handler<{ id: string; circleId: string }>(
  async (req, ctx) => {
    const session = await requireSession(req);
    const { id, circleId } = parseParams(await ctx.params, CircleParamsSchema);
    await assertCanAccessProject(session.user.id, session.user.role, id, "view");
    const circle = await getIssueCircleById(circleId);
    return ok(circle);
  },
);

export const PATCH = handler<{ id: string; circleId: string }>(
  async (req, ctx) => {
    const session = await requireSession(req);
    const { id, circleId } = parseParams(await ctx.params, CircleParamsSchema);
    await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
    const patch = await parseJson(req, UpdateIssueCircleSchema);
    const circle = await updateIssueCircle(circleId, patch);
    return ok(circle);
  },
);

export const DELETE = handler<{ id: string; circleId: string }>(
  async (req, ctx) => {
    const session = await requireSession(req);
    const { id, circleId } = parseParams(await ctx.params, CircleParamsSchema);
    await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
    await deleteIssueCircle(circleId);
    return noContent();
  },
);
