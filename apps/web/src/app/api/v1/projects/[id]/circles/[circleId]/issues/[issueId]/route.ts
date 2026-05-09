import { z } from "zod";

import { handler, noContent, parseParams, requireSession } from "@/lib/api";
import { removeIssueFromCircle } from "@/server/issue-circles";

const CircleIssueParamsSchema = z.object({
  id: z.string().uuid(),
  circleId: z.string().uuid(),
  issueId: z.string().uuid(),
});

export const DELETE = handler<{
  id: string;
  circleId: string;
  issueId: string;
}>(async (req, ctx) => {
  await requireSession(req);
  const { circleId, issueId } = parseParams(
    await ctx.params,
    CircleIssueParamsSchema,
  );
  await removeIssueFromCircle(circleId, issueId);
  return noContent();
});
