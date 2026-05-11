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
import {
  createAgentIssueComment,
  createIssueComment,
  listIssueComments,
  postAgentProcessingAck,
  triggerCommentMentions,
} from "@/server/comments";
import { findCommentById } from "@/server/comments/comment.repository";
import { getHostClientForUser, withHostClient } from "@/server/host";
import { findSessionById } from "@/server/sessions/session.repository";

const SESSION_GONE_NOTICE =
  "The agent session for this comment is no longer available, so the reply above wasn't forwarded.";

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
  const host = await getHostClientForUser(session.user.id);

  // Decide what to do once the reply is posted: forward it into the
  // agent's Claude Code session, or post an explanatory notice when the
  // session is gone so the user knows their reply won't reach the agent.
  let forwardSessionId: string | null = null;
  let forwardAgentId: string | null = null;
  let sessionGoneParentId: string | null = null;
  if (input.parentId) {
    const parent = await findCommentById(input.parentId);
    if (parent && parent.issueId === id && parent.actorType === "agent") {
      if (!parent.sessionId) {
        sessionGoneParentId = parent.id;
      } else {
        const target = await findSessionById(parent.sessionId);
        if (!target) {
          // FK is ON DELETE SET NULL so this normally can't happen, but
          // guard against races by treating it the same as a null id.
          sessionGoneParentId = parent.id;
        } else if (
          target.agentRunStatus === "running" ||
          host.isAgentRunning(target.id)
        ) {
          throw ApiError.conflict(
            "Agent is currently running — wait for it to finish before replying",
          );
        } else {
          forwardSessionId = target.id;
          forwardAgentId = parent.agentId ?? target.agentId ?? null;
        }
      }
    }
  }

  const comment = await createIssueComment(id, session.user.id, input);

  if (forwardSessionId) {
    try {
      await withHostClient(host, () =>
        host.sendAgentMessage(forwardSessionId, {
          prompt: input.content,
        }),
      );
      await postAgentProcessingAck(
        id,
        comment.id,
        forwardAgentId,
        forwardSessionId,
      );
    } catch (err) {
      // Comment is already committed; surface the failure but don't roll
      // back. The user can retry by replying again.
      console.error("Failed to forward reply to agent session", err);
    }
  } else if (sessionGoneParentId) {
    try {
      await createAgentIssueComment(
        id,
        null,
        null,
        SESSION_GONE_NOTICE,
        sessionGoneParentId,
      );
    } catch (err) {
      console.error("Failed to post session-gone notice", err);
    }
  }

  // @mention triggering: any `@<agent-name>` in the comment fans out into
  // session sends (or new sessions). We skip whichever session was already
  // handled by the parent-reply forward above so the same agent doesn't
  // receive the message twice.
  await triggerCommentMentions(id, comment.id, input.content, {
    skipSessionIds: forwardSessionId
      ? new Set([forwardSessionId])
      : undefined,
  });

  return created(comment);
});
