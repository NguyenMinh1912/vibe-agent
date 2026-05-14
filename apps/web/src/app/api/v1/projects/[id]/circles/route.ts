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
import { IdSchema } from "@/lib/validations/common";
import { CreateIssueCircleSchema } from "@/lib/validations/issue-circle-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import { createIssueCircle, listIssueCircles } from "@/server/issue-circles";

const ListCirclesQuerySchema = z.object({
  // Optional: cap the response to the most recent N circles. The sidebar
  // uses this to fetch only the last 3 entries.
  limit: z.coerce.number().int().positive().max(50).optional(),
});

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "view");
  const { limit } = parseQuery(req, ListCirclesQuerySchema);
  const circles = await listIssueCircles(id, limit ? { limit } : {});
  return ok(circles);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
  const input = await parseJson(req, CreateIssueCircleSchema);
  const circle = await createIssueCircle(id, input);
  return created(circle);
});
