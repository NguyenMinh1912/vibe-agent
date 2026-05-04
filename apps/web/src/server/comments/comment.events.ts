import "server-only";

import type { CommentDTO } from "@/lib/validations/comment-schema";

export type CommentEvent =
  | { type: "comment.created"; comment: CommentDTO }
  | { type: "comment.updated"; comment: CommentDTO }
  | { type: "comment.deleted"; commentId: string };

type Listener = (event: CommentEvent) => void;

const listeners = new Map<string, Set<Listener>>();

export function subscribeIssueComments(
  issueId: string,
  listener: Listener,
): () => void {
  let set = listeners.get(issueId);
  if (!set) {
    set = new Set();
    listeners.set(issueId, set);
  }
  set.add(listener);
  return () => {
    const s = listeners.get(issueId);
    if (!s) return;
    s.delete(listener);
    if (s.size === 0) listeners.delete(issueId);
  };
}

export function publishCommentEvent(
  issueId: string,
  event: CommentEvent,
): void {
  const set = listeners.get(issueId);
  if (!set) return;
  for (const fn of set) {
    try {
      fn(event);
    } catch {
      // swallow listener errors
    }
  }
}
