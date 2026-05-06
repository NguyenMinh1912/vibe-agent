import "server-only";

import { createEventBus } from "@/server/events/event-bus";
import type { CommentDTO } from "@/lib/validations/comment-schema";

export type CommentEvent =
  | { type: "comment.created"; comment: CommentDTO }
  | { type: "comment.updated"; comment: CommentDTO }
  | { type: "comment.deleted"; commentId: string };

const bus = createEventBus<CommentEvent>("__vibeCommentListeners");

export function subscribeIssueComments(
  issueId: string,
  listener: (event: CommentEvent) => void,
): () => void {
  return bus.subscribe(issueId, listener);
}

export function publishCommentEvent(
  issueId: string,
  event: CommentEvent,
): void {
  bus.publish(issueId, event);
}
