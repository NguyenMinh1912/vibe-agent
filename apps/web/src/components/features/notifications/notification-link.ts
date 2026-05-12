import type { NotificationDTO } from "@/lib/validations/notification-schema";

// Maps a notification's subject to a deep link in the app. Conversation
// issues open in the project chat page; regular issues use the canonical
// detail page, falling back to the workspace-level issues drawer when no
// projectId is stored on the notification.
export function notificationHref(n: NotificationDTO): string | null {
  const issueId =
    typeof n.payload.issueId === "string" ? n.payload.issueId : null;
  if (!issueId) return null;

  if (n.payload.issueKind === "conversation" && n.projectId) {
    return `/projects/${n.projectId}/chat?conversation=${issueId}`;
  }

  const base = n.projectId
    ? `/projects/${n.projectId}/issues/${issueId}`
    : `/issues?issue=${issueId}`;

  const commentId =
    typeof n.payload.commentId === "string" ? n.payload.commentId : null;
  if (n.subjectType === "comment" && commentId) {
    return `${base}#comment-${commentId}`;
  }
  return base;
}
