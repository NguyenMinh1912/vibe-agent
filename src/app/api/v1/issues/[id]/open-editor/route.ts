import { z } from "zod";

import {
  ApiError,
  handler,
  noContent,
  parseParams,
  parseQuery,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { openInVSCode } from "@/server/editor";
import {
  getSessionById,
  listSessionsByIssue,
} from "@/server/sessions";

const QuerySchema = z.object({
  session: z.string().uuid().optional(),
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  const { session: sessionId } = parseQuery(req, QuerySchema);

  let target;
  if (sessionId) {
    target = await getSessionById(sessionId);
    if (target.issueId !== issueId) {
      throw ApiError.notFound("Session not found");
    }
  } else {
    const sessions = await listSessionsByIssue(issueId);
    target = sessions[0];
  }

  if (!target?.worktreePath) {
    throw ApiError.unprocessable("No session worktree available for this issue");
  }

  await openInVSCode(target.worktreePath);
  return noContent();
});
