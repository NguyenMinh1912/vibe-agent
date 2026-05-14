import { z } from "zod";

import { handler, noContent, parseParams, requireSession } from "@/lib/api";
import { assertCanAccessProject } from "@/server/auth/access";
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
  const session = await requireSession(req);
  const { id, circleId, issueId } = parseParams(
    await ctx.params,
    CircleIssueParamsSchema,
  );
  await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
  await removeIssueFromCircle(circleId, issueId);
  return noContent();
});
