import "server-only";

import type { CommentEvent } from "@/server/comments/comment.events";
import { listIssueParticipantUserIds } from "@/server/comments/comment.repository";

import type { NotificationRule } from "../notification.listener";

// Decides whether a comment event should produce a `comment_created`
// notification. Skips:
//   - non-create events (only newly-posted comments are notify-worthy)
//   - the lightweight "Got it — processing…" agent ack (filler noise)
//   - events with no resolvable recipients (the actor is excluded from
//     their own notification by the dispatcher, but if there are no
//     other participants there's nothing to send)
export const commentCreatedRule: NotificationRule<CommentEvent> = async (
  event,
) => {
  if (event.type !== "comment.created") return null;
  const { comment, context } = event;
  if (context.isProcessingAck) return null;

  const recipients = await listIssueParticipantUserIds(comment.issueId);
  if (recipients.length === 0) return null;

  const isAgent = comment.actorType === "agent";
  return {
    type: "comment_created",
    actorType: isAgent ? "agent" : "user",
    actorId: isAgent ? null : comment.author.id,
    subjectType: "comment",
    subjectId: comment.id,
    projectId: context.projectId,
    payload: {
      issueId: comment.issueId,
      issueKey: context.issueKey,
      issueTitle: context.issueTitle,
      issueKind: context.issueKind,
      commentId: comment.id,
      snippet: buildSnippet(comment.content),
      agentName: isAgent ? comment.author.name : undefined,
      agentIcon: isAgent ? comment.author.icon ?? null : undefined,
    },
    recipientUserIds: recipients,
  };
};

function buildSnippet(content: string): string {
  const trimmed = content.trim().replace(/\s+/g, " ");
  return trimmed.length > 200 ? `${trimmed.slice(0, 197)}…` : trimmed;
}
