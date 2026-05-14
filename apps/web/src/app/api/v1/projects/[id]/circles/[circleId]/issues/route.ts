import { z } from "zod";

import {
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  parseQuery,
  requireSession,
} from "@/lib/api";
import {
  AddIssuesToCircleSchema,
  ListCircleIssuesQuerySchema,
} from "@/lib/validations/issue-circle-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import {
  addIssuesToCircle,
  listIssuesInCircle,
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
    const q = parseQuery(req, ListCircleIssuesQuerySchema);
    const { items, total, page, pageSize } = await listIssuesInCircle(
      circleId,
      q,
    );
    return ok(items, { meta: { page, pageSize, total } });
  },
);

export const POST = handler<{ id: string; circleId: string }>(
  async (req, ctx) => {
    const session = await requireSession(req);
    const { id, circleId } = parseParams(await ctx.params, CircleParamsSchema);
    await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
    const input = await parseJson(req, AddIssuesToCircleSchema);
    const result = await addIssuesToCircle(circleId, input.issueIds);
    return created(result);
  },
);
