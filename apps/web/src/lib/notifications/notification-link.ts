import type {
  NotificationDTO,
  NotificationPayload,
} from "@/lib/validations/notification-schema";

// Minimal shape the link resolver needs. Lets non-DTO callers (e.g. a
// service worker reading data from a raw FCM payload) build links without
// inflating their input into a full DTO.
export type NotificationLinkable = {
  subjectType?: NotificationDTO["subjectType"] | string;
  projectId?: string | null;
  payload: NotificationPayload;
};

// Maps a notification's subject to a deep link in the app. Conversation
// issues open in the project chat page; regular issues use the canonical
// detail page, falling back to the workspace-level issues drawer when no
// projectId is stored on the notification.
export function notificationHref(n: NotificationLinkable): string | null {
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
