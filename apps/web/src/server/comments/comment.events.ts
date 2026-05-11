import "server-only";

import { createEventBus } from "@/server/events/event-bus";
import type { CommentDTO } from "@/lib/validations/comment-schema";

// Extra fields side-effect listeners need to decide whether to act on a
// new comment without round-tripping the DB themselves. The WS layer
// forwards the whole event to clients; clients ignore unknown fields.
export type CommentCreatedContext = {
  projectId: string;
  issueKey: string;
  issueTitle: string;
  // Lets the notification layer pick the right deep link without
  // re-fetching the issue (conversations open the chat page, regular
  // issues open the issue detail page).
  issueKind: "issue" | "conversation";
  // True for the lightweight "Got it — processing…" agent placeholder.
  // Notification rules use this to skip pinging users for filler comments.
  isProcessingAck: boolean;
};

export type CommentEvent =
  | {
      type: "comment.created";
      comment: CommentDTO;
      context: CommentCreatedContext;
    }
  | { type: "comment.updated"; comment: CommentDTO }
  | { type: "comment.deleted"; commentId: string };

export const commentEventBus = createEventBus<CommentEvent>(
  "__vibeCommentListeners",
);

export function subscribeIssueComments(
  issueId: string,
  listener: (event: CommentEvent) => void,
): () => void {
  return commentEventBus.subscribe(issueId, listener);
}

export function publishCommentEvent(
  issueId: string,
  event: CommentEvent,
): void {
  commentEventBus.publish(issueId, event);
}
