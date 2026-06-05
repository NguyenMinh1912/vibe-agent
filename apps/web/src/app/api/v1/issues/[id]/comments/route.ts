import {
  ApiError,
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { renderMentionTokensAsText } from "@/lib/comments/mentions";
import { CreateCommentSchema } from "@/lib/validations/comment-schema";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessIssue } from "@/server/auth/access";
import {
  createAgentIssueComment,
  createIssueComment,
  listIssueComments,
  postAgentProcessingAck,
  triggerCommentMentions,
} from "@/server/comments";
import { findCommentById } from "@/server/comments/comment.repository";
import {
  appendAttachmentPaths,
  materializeCommentAttachmentsOnHost,
} from "@/server/uploads";
import {
  getHostClient,
  getHostClientForSession,
  getHostContextForUser,
  withHostClient,
  withHostContext,
} from "@/server/host";
import { createLogger } from "@/server/log";
import { findSessionById } from "@/server/sessions/session.repository";

const log = createLogger("issue-comments");

const SESSION_GONE_NOTICE =
  "The agent session for this comment is no longer available, so the reply above wasn't forwarded.";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, id, "view");
  const comments = await listIssueComments(id);
  return ok(comments);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, id, "edit");
  const input = await parseJson(req, CreateCommentSchema);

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
        } else {
          // `isAgentRunning` only reflects state on the host that owns
          // the run — the user's currently-active host would lie if
          // they've switched since the session started. Route this
          // check (and the forward below) by the session's bound host.
          const sessionHost = getHostClient(target.hostId ?? null);
          const liveRun = await withHostClient(sessionHost, () =>
            sessionHost.isAgentRunning(target.id),
          );
          if (target.agentRunStatus === "running" || liveRun) {
            throw ApiError.conflict(
              "Agent is currently running — wait for it to finish before replying",
            );
          }
          forwardSessionId = target.id;
          forwardAgentId = parent.agentId ?? target.agentId ?? null;
        }
      }
    }
  }

  const comment = await createIssueComment(id, session.user.id, input);

  if (forwardSessionId) {
    try {
      // sendAgentMessage drives the tmux + claude session on the host
      // that started it — never the replying user's active host.
      const sessionHost = await getHostClientForSession(forwardSessionId);
      await withHostClient(sessionHost, async () => {
        // Push any attached images onto the session's host and reference
        // them by absolute path so the CLI can read them.
        const imagePaths = await materializeCommentAttachmentsOnHost(
          comment.id,
          sessionHost,
        );
        await sessionHost.sendAgentMessage(forwardSessionId, {
          // Forward the human-readable form so the agent's prompt carries
          // `@Name` rather than the raw `[@Name](agent:id)` mention token.
          prompt: appendAttachmentPaths(
            renderMentionTokensAsText(input.content),
            imagePaths,
          ),
        });
      });
      await postAgentProcessingAck(
        id,
        comment.id,
        forwardAgentId,
        forwardSessionId,
      );
    } catch (err) {
      // Comment is already committed; surface the failure but don't roll
      // back. The user can retry by replying again.
      log.error("failed to forward reply to agent session", err, {
        issueId: id,
        commentId: comment.id,
        sessionId: forwardSessionId,
        agentId: forwardAgentId,
        userId: session.user.id,
      });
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
      log.error("failed to post session-gone notice", err, {
        issueId: id,
        parentCommentId: sessionGoneParentId,
      });
    }
  }

  // @mention triggering: any `@<agent-name>` in the comment fans out into
  // session sends (or new sessions). We skip whichever session was already
  // handled by the parent-reply forward above so the same agent doesn't
  // receive the message twice.
  //
  // Wrap with `withHostContext` so the inner `startSession` (when a mention
  // creates a fresh session) reads the commenter's `active_host_id` via
  // `currentHostId()` and routes through that host's client. Without this
  // the call falls through to the in-process HostClient and runs against
  // the web app's local filesystem instead of the user's paired host.
  const mentionCtx = await getHostContextForUser(session.user.id);
  await withHostContext(mentionCtx, () =>
    triggerCommentMentions(id, comment.id, input.content, {
      skipSessionIds: forwardSessionId
        ? new Set([forwardSessionId])
        : undefined,
    }),
  );

  return created(comment);
});
