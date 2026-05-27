import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

// Discrete event types the system emits notifications for. New types
// extend this enum (followed by a Drizzle migration) — no schema column
// changes needed because the type-specific data lives in `payload` jsonb.
export const notificationTypeEnum = pgEnum("notification_type", [
  "comment_created",
  "comment_mention",
  "session_succeeded",
  "session_failed",
  "agent_question",
]);

// What kind of actor caused the event. Lets the UI render an avatar even
// when the actor is an automated agent or the system itself.
export const notificationActorTypeEnum = pgEnum("notification_actor_type", [
  "user",
  "agent",
  "system",
]);

// The thing the notification is about. `subject_id` is intentionally
// polymorphic (no FK) so we can target rows in different tables.
export const notificationSubjectTypeEnum = pgEnum(
  "notification_subject_type",
  ["issue", "comment", "session", "project"],
);

// Channels the dispatcher can route a notification through. New entries
// here are the only enum change needed when adding email/slack/etc.; the
// channel implementation registers itself with the dispatcher.
export const notificationChannelEnum = pgEnum("notification_channel", [
  "websocket",
  "fcm",
]);

// Per-target delivery state. The notification row is the canonical event;
// each target row tracks one user × one channel.
export const notificationTargetStatusEnum = pgEnum(
  "notification_target_status",
  ["pending", "delivered", "failed", "skipped"],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: notificationTypeEnum("type").notNull(),
    actorType: notificationActorTypeEnum("actor_type")
      .notNull()
      .default("user"),
    // Null when the actor is an agent or the system, or when the user row
    // is later deleted. UI falls back to actorType to render a label.
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    subjectType: notificationSubjectTypeEnum("subject_type").notNull(),
    subjectId: uuid("subject_id").notNull(),
    // Optional scoping hint — used to filter notifications by project in
    // the UI without joining through subject tables.
    projectId: uuid("project_id"),
    // Type-specific extra fields (issue key, snippet, agent name, …).
    // Keeping it loose lets new notification types ship without column
    // migrations.
    payload: jsonb("payload").notNull().default({}),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("notifications_created_at_idx").on(t.createdAt)],
);

export const notificationTargets = pgTable(
  "notification_targets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    channel: notificationChannelEnum("channel").notNull().default("websocket"),
    status: notificationTargetStatusEnum("status").notNull().default("pending"),
    readAt: timestamp("read_at"),
    deliveredAt: timestamp("delivered_at"),
    error: text("error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    // Unread-count and inbox queries scope by user; the partial-style
    // composite covers both the list and unread filter.
    index("notification_targets_user_created_idx").on(
      t.userId,
      t.createdAt.desc(),
    ),
    index("notification_targets_user_unread_idx").on(t.userId, t.readAt),
    // Prevent the dispatcher from inserting the same (notification, user,
    // channel) twice on retry.
    uniqueIndex("notification_targets_unique_idx").on(
      t.notificationId,
      t.userId,
      t.channel,
    ),
  ],
);

export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type NotificationTarget = typeof notificationTargets.$inferSelect;
export type NewNotificationTarget = typeof notificationTargets.$inferInsert;
