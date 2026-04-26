import {
  ApiError,
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { CreateCommentSchema } from "@/lib/validations/comment-schema";
import { IdSchema } from "@/lib/validations/common";
import { createIssueComment, listIssueComments } from "@/server/comments";
import { findCommentById } from "@/server/comments/comment.repository";
import { isAgentRunning, sendAgentMessage } from "@/server/sessions";
import { findSessionById } from "@/server/sessions/session.repository";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const comments = await listIssueComments(id);
  return ok(comments);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreateCommentSchema);

  // If this reply targets an agent comment, we'll forward the same text
  // back into that agent's Claude Code session via `claude -p --resume`.
  // Validate the session is reachable and idle before persisting so we
  // don't leave an orphaned reply when the agent is busy.
  let forwardSessionId: string | null = null;
  if (input.parentId) {
    const parent = await findCommentById(input.parentId);
    if (
      parent &&
      parent.issueId === id &&
      parent.actorType === "agent" &&
      parent.sessionId
    ) {
      const target = await findSessionById(parent.sessionId);
      if (!target) {
        throw ApiError.unprocessable(
          "The agent session for this comment no longer exists",
        );
      }
      if (target.agentRunStatus === "running" || isAgentRunning(target.id)) {
        throw ApiError.conflict(
          "Agent is currently running — wait for it to finish before replying",
        );
      }
      forwardSessionId = target.id;
    }
  }

  const comment = await createIssueComment(id, session.user.id, input);

  if (forwardSessionId) {
    try {
      await sendAgentMessage(forwardSessionId, { prompt: input.content });
    } catch (err) {
      // Comment is already committed; surface the failure but don't roll
      // back. The user can retry by replying again.
      console.error("Failed to forward reply to agent session", err);
    }
  }

  return created(comment);
});
