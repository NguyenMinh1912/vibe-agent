import "server-only";

import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  notifications,
  notificationTargets,
  type NewNotification,
  type NewNotificationTarget,
  type Notification,
  type NotificationTarget,
} from "@/lib/db/schema/notifications";
import { users, type User } from "@/lib/db/schema/users";
import type {
  NotificationActor,
  NotificationActorType,
  NotificationDTO,
  NotificationPayload,
  NotificationSubjectType,
  NotificationType,
} from "@/lib/validations/notification-schema";

export type NotificationWithTarget = {
  notification: Notification;
  target: NotificationTarget;
  actorUser: Pick<User, "id" | "name" | "email"> | null;
};

const SELECT_FIELDS = {
  // notifications
  nId: notifications.id,
  nType: notifications.type,
  nActorType: notifications.actorType,
  nActorId: notifications.actorId,
  nSubjectType: notifications.subjectType,
  nSubjectId: notifications.subjectId,
  nProjectId: notifications.projectId,
  nPayload: notifications.payload,
  nCreatedAt: notifications.createdAt,
  // targets
  tId: notificationTargets.id,
  tNotificationId: notificationTargets.notificationId,
  tUserId: notificationTargets.userId,
  tChannel: notificationTargets.channel,
  tStatus: notificationTargets.status,
  tReadAt: notificationTargets.readAt,
  tDeliveredAt: notificationTargets.deliveredAt,
  tError: notificationTargets.error,
  tCreatedAt: notificationTargets.createdAt,
  tUpdatedAt: notificationTargets.updatedAt,
  // joined actor (only used when actorType === "user")
  userId: users.id,
  userName: users.name,
  userEmail: users.email,
} as const;

type Row = {
  nId: string;
  nType: NotificationType;
  nActorType: NotificationActorType;
  nActorId: string | null;
  nSubjectType: NotificationSubjectType;
  nSubjectId: string;
  nProjectId: string | null;
  nPayload: unknown;
  nCreatedAt: Date;
  tId: string;
  tNotificationId: string;
  tUserId: string;
  tChannel: NotificationTarget["channel"];
  tStatus: NotificationTarget["status"];
  tReadAt: Date | null;
  tDeliveredAt: Date | null;
  tError: string | null;
  tCreatedAt: Date;
  tUpdatedAt: Date;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
};

function toNotificationWithTarget(row: Row): NotificationWithTarget {
  return {
    notification: {
      id: row.nId,
      type: row.nType,
      actorType: row.nActorType,
      actorId: row.nActorId,
      subjectType: row.nSubjectType,
      subjectId: row.nSubjectId,
      projectId: row.nProjectId,
      payload: (row.nPayload ?? {}) as Record<string, unknown>,
      createdAt: row.nCreatedAt,
    },
    target: {
      id: row.tId,
      notificationId: row.tNotificationId,
      userId: row.tUserId,
      channel: row.tChannel,
      status: row.tStatus,
      readAt: row.tReadAt,
      deliveredAt: row.tDeliveredAt,
      error: row.tError,
      createdAt: row.tCreatedAt,
      updatedAt: row.tUpdatedAt,
    },
    actorUser:
      row.userId && row.userName && row.userEmail
        ? { id: row.userId, name: row.userName, email: row.userEmail }
        : null,
  };
}

function buildActor(row: NotificationWithTarget): NotificationActor {
  const payload = (row.notification.payload ?? {}) as NotificationPayload;
  if (row.notification.actorType === "agent") {
    return {
      type: "agent",
      id: null,
      name: payload.agentName ?? "Agent",
      email: null,
      icon: payload.agentIcon ?? null,
    };
  }
  if (row.notification.actorType === "system") {
    return {
      type: "system",
      id: null,
      name: "System",
      email: null,
      icon: null,
    };
  }
  return {
    type: "user",
    id: row.actorUser?.id ?? null,
    name: row.actorUser?.name ?? "Someone",
    email: row.actorUser?.email ?? null,
    icon: null,
  };
}

export function rowToDTO(row: NotificationWithTarget): NotificationDTO {
  return {
    id: row.notification.id,
    targetId: row.target.id,
    type: row.notification.type,
    actor: buildActor(row),
    subjectType: row.notification.subjectType,
    subjectId: row.notification.subjectId,
    projectId: row.notification.projectId,
    payload: (row.notification.payload ?? {}) as NotificationPayload,
    readAt: row.target.readAt ? row.target.readAt.toISOString() : null,
    createdAt: row.notification.createdAt.toISOString(),
  };
}

export async function insertNotification(
  data: NewNotification,
): Promise<Notification> {
  const [row] = await db.insert(notifications).values(data).returning();
  if (!row) throw new Error("Failed to insert notification");
  return row;
}

export async function insertNotificationTargets(
  rows: NewNotificationTarget[],
): Promise<NotificationTarget[]> {
  if (rows.length === 0) return [];
  // onConflictDoNothing handles the rare case where the dispatcher retries
  // and re-emits the same (notification, user, channel) tuple.
  return db
    .insert(notificationTargets)
    .values(rows)
    .onConflictDoNothing()
    .returning();
}

export async function listForUser(args: {
  userId: string;
  limit: number;
  cursor: Date | null;
  filter: "all" | "unread";
}): Promise<NotificationWithTarget[]> {
  const { userId, limit, cursor, filter } = args;
  const conditions = [eq(notificationTargets.userId, userId)];
  if (filter === "unread") {
    conditions.push(isNull(notificationTargets.readAt));
  }
  if (cursor) {
    // Cursor is the createdAt of the last seen target row; rows are
    // returned newest-first, so we want strictly older entries.
    conditions.push(lt(notificationTargets.createdAt, cursor));
  }

  const rows = await db
    .select(SELECT_FIELDS)
    .from(notificationTargets)
    .innerJoin(
      notifications,
      eq(notifications.id, notificationTargets.notificationId),
    )
    .leftJoin(users, eq(users.id, notifications.actorId))
    .where(and(...conditions))
    .orderBy(desc(notificationTargets.createdAt))
    .limit(limit);

  return rows.map(toNotificationWithTarget);
}

export async function findOneForUser(
  targetId: string,
  userId: string,
): Promise<NotificationWithTarget | null> {
  const [row] = await db
    .select(SELECT_FIELDS)
    .from(notificationTargets)
    .innerJoin(
      notifications,
      eq(notifications.id, notificationTargets.notificationId),
    )
    .leftJoin(users, eq(users.id, notifications.actorId))
    .where(
      and(
        eq(notificationTargets.id, targetId),
        eq(notificationTargets.userId, userId),
      ),
    )
    .limit(1);
  return row ? toNotificationWithTarget(row) : null;
}

export async function countUnreadForUser(userId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notificationTargets)
    .where(
      and(
        eq(notificationTargets.userId, userId),
        isNull(notificationTargets.readAt),
      ),
    );
  return row?.count ?? 0;
}

export async function markTargetRead(
  targetId: string,
  userId: string,
): Promise<NotificationTarget | null> {
  const now = new Date();
  const [row] = await db
    .update(notificationTargets)
    .set({ readAt: now, updatedAt: now })
    .where(
      and(
        eq(notificationTargets.id, targetId),
        eq(notificationTargets.userId, userId),
        // Idempotent: don't overwrite an existing readAt so the timestamp
        // reflects the first time the user marked it read.
        isNull(notificationTargets.readAt),
      ),
    )
    .returning();
  return row ?? null;
}

export async function markAllReadForUser(userId: string): Promise<Date> {
  const now = new Date();
  await db
    .update(notificationTargets)
    .set({ readAt: now, updatedAt: now })
    .where(
      and(
        eq(notificationTargets.userId, userId),
        isNull(notificationTargets.readAt),
      ),
    );
  return now;
}

export async function updateTargetDelivery(
  targetId: string,
  patch: {
    status: NotificationTarget["status"];
    deliveredAt?: Date | null;
    error?: string | null;
  },
): Promise<void> {
  await db
    .update(notificationTargets)
    .set({
      status: patch.status,
      deliveredAt: patch.deliveredAt ?? null,
      error: patch.error ?? null,
      updatedAt: new Date(),
    })
    .where(eq(notificationTargets.id, targetId));
}
