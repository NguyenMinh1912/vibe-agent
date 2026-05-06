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
    await requireSession(req);
    const { circleId } = parseParams(await ctx.params, CircleParamsSchema);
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
    await requireSession(req);
    const { circleId } = parseParams(await ctx.params, CircleParamsSchema);
    const input = await parseJson(req, AddIssuesToCircleSchema);
    const result = await addIssuesToCircle(circleId, input.issueIds);
    return created(result);
  },
);
