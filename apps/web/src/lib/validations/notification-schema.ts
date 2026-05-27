import { z } from "zod";

export const NOTIFICATION_TYPES = [
  "comment_created",
  "comment_mention",
  "session_succeeded",
  "session_failed",
  // Agent paused on Claude's built-in AskUserQuestion prompt and is
  // waiting for the user to answer in the session terminal (VIBE-281).
  "agent_question",
] as const;
export const NotificationTypeSchema = z.enum(NOTIFICATION_TYPES);
export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const NOTIFICATION_ACTOR_TYPES = ["user", "agent", "system"] as const;
export const NotificationActorTypeSchema = z.enum(NOTIFICATION_ACTOR_TYPES);
export type NotificationActorType = z.infer<typeof NotificationActorTypeSchema>;

export const NOTIFICATION_SUBJECT_TYPES = [
  "issue",
  "comment",
  "session",
  "project",
] as const;
export const NotificationSubjectTypeSchema = z.enum(
  NOTIFICATION_SUBJECT_TYPES,
);
export type NotificationSubjectType = z.infer<
  typeof NotificationSubjectTypeSchema
>;

// Loose payload shape — keeps the door open for new notification types
// without bumping a schema version. Consumers narrow on `type` to read
// the fields they care about.
export const NotificationPayloadSchema = z
  .object({
    title: z.string().optional(),
    body: z.string().optional(),
    issueKey: z.string().optional(),
    issueId: z.string().uuid().optional(),
    issueTitle: z.string().optional(),
    // Drives notification navigation: "conversation" issues open the
    // project chat page, regular issues open the issue detail page.
    issueKind: z.enum(["issue", "conversation"]).optional(),
    commentId: z.string().uuid().optional(),
    sessionId: z.string().uuid().optional(),
    agentName: z.string().optional(),
    agentIcon: z.string().nullable().optional(),
    snippet: z.string().optional(),
  })
  .catchall(z.unknown());
export type NotificationPayload = z.infer<typeof NotificationPayloadSchema>;

export type NotificationActor = {
  type: NotificationActorType;
  id: string | null;
  name: string;
  email: string | null;
  icon: string | null;
};

export type NotificationDTO = {
  id: string;
  // The id of the per-user delivery row — what mark-as-read mutates.
  targetId: string;
  type: NotificationType;
  actor: NotificationActor;
  subjectType: NotificationSubjectType;
  subjectId: string;
  projectId: string | null;
  payload: NotificationPayload;
  readAt: string | null;
  createdAt: string;
};

export const ListNotificationsQuerySchema = z.object({
  // Cursor-based: the cursor is the createdAt ISO timestamp of the last
  // row in the previous page. Optional means "first page".
  cursor: z.string().datetime().optional(),
  limit: z.coerce.number().int().positive().max(100).default(20),
  filter: z.enum(["all", "unread"]).default("all"),
});
export type ListNotificationsQuery = z.infer<
  typeof ListNotificationsQuerySchema
>;

export type ListNotificationsResult = {
  items: NotificationDTO[];
  nextCursor: string | null;
};

export type UnreadCountDTO = { count: number };

export type NotificationStreamEvent =
  | { type: "notification.created"; notification: NotificationDTO }
  | { type: "notification.read"; targetId: string; readAt: string }
  | { type: "notification.read_all"; readAt: string }
  | { type: "notification.unread_count"; count: number };
