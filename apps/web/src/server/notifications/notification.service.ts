import "server-only";

import { ApiError } from "@/lib/api";
import { findUserById } from "@/server/auth/user.repository";
import type {
  NewNotification,
  NewNotificationTarget,
} from "@/lib/db/schema/notifications";
import type {
  ListNotificationsQuery,
  ListNotificationsResult,
  NotificationActorType,
  NotificationDTO,
  NotificationPayload,
  NotificationSubjectType,
  NotificationType,
  UnreadCountDTO,
} from "@/lib/validations/notification-schema";

import "./channels";
import {
  getChannel,
  listChannels,
  type NotificationChannelKey,
} from "./notification.dispatcher";
import {
  countUnreadForUser,
  findOneForUser,
  insertNotification,
  insertNotificationTargets,
  listForUser,
  markAllReadForUser,
  markTargetRead,
  rowToDTO,
  updateTargetDelivery,
  type NotificationWithTarget,
} from "./notification.repository";
import { publishUserNotificationEvent } from "./notification.events";

export type CreateNotificationInput = {
  type: NotificationType;
  actorType: NotificationActorType;
  actorId?: string | null;
  subjectType: NotificationSubjectType;
  subjectId: string;
  projectId?: string | null;
  payload?: NotificationPayload;
  // Recipient userIds. Duplicates are deduped; the actor (if a user) is
  // automatically excluded so a user doesn't get notified of their own
  // action.
  recipientUserIds: string[];
  // Channels to attempt for each recipient. Defaults to every registered
  // channel — the channel can still skip a delivery via isEnabledFor.
  channels?: NotificationChannelKey[];
};

export async function createNotification(
  input: CreateNotificationInput,
): Promise<void> {
  const recipients = dedupeAndExcludeActor(
    input.recipientUserIds,
    input.actorType === "user" ? input.actorId ?? null : null,
  );
  if (recipients.length === 0) return;

  const channelImpls =
    input.channels?.map((k) => getChannel(k)).filter(notNull) ??
    listChannels();
  if (channelImpls.length === 0) return;

  const notification = await insertNotification({
    type: input.type,
    actorType: input.actorType,
    actorId: input.actorId ?? null,
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    projectId: input.projectId ?? null,
    payload: (input.payload ?? {}) as NewNotification["payload"],
  });

  // Resolve which channels to use per recipient up-front so the insert
  // is one round-trip; channels that opt out simply don't get a target row.
  const targetRows: NewNotificationTarget[] = [];
  for (const userId of recipients) {
    for (const channel of channelImpls) {
      const enabled = await channel.isEnabledFor({
        userId,
        type: input.type,
      });
      if (!enabled) continue;
      targetRows.push({
        notificationId: notification.id,
        userId,
        channel: channel.key,
        status: "pending",
      });
    }
  }
  const inserted = await insertNotificationTargets(targetRows);

  // Look up the actor user once so the broadcast DTO has the right name.
  // Agent / system actors have their display info in payload, so they
  // don't need a join.
  const actorUser =
    notification.actorType === "user" && notification.actorId
      ? await findUserById(notification.actorId).catch(() => null)
      : null;

  await Promise.all(
    inserted.map(async (target) => {
      const channel = getChannel(target.channel);
      if (!channel) {
        await updateTargetDelivery(target.id, {
          status: "skipped",
          error: "channel_not_registered",
        });
        return;
      }
      const dto = rowToDTO({
        notification,
        target,
        actorUser: actorUser
          ? {
              id: actorUser.id,
              name: actorUser.name,
              email: actorUser.email,
            }
          : null,
      });
      try {
        await channel.deliver({ target, notification, dto });
        await updateTargetDelivery(target.id, {
          status: "delivered",
          deliveredAt: new Date(),
        });
      } catch (err) {
        await updateTargetDelivery(target.id, {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
        });
      }

      // Always push a fresh unread count over WS so the bell badge stays
      // accurate without an extra round-trip from the client.
      try {
        const count = await countUnreadForUser(target.userId);
        publishUserNotificationEvent(target.userId, {
          type: "notification.unread_count",
          count,
        });
      } catch {
        // Best-effort — the count will refresh on the next list/refresh.
      }
    }),
  );
}

export async function listNotificationsForUser(
  userId: string,
  q: ListNotificationsQuery,
): Promise<ListNotificationsResult> {
  const cursor = q.cursor ? new Date(q.cursor) : null;
  const rows = await listForUser({
    userId,
    limit: q.limit,
    cursor,
    filter: q.filter,
  });
  const items = rows.map(rowToDTO);
  // The cursor is the createdAt of the oldest row in the page. Returning
  // null when the page is short signals "no more pages" to the client.
  const last = rows[rows.length - 1];
  const nextCursor =
    rows.length === q.limit && last
      ? last.target.createdAt.toISOString()
      : null;
  return { items, nextCursor };
}

export async function getUnreadCount(
  userId: string,
): Promise<UnreadCountDTO> {
  const count = await countUnreadForUser(userId);
  return { count };
}

export async function markNotificationRead(
  targetId: string,
  userId: string,
): Promise<NotificationDTO> {
  const updated = await markTargetRead(targetId, userId);
  // If the row didn't update we still want to return the current state —
  // an already-read notification shouldn't 404 on a redundant click.
  if (!updated) {
    const existing = await findOneForUser(targetId, userId);
    if (!existing) throw ApiError.notFound("Notification not found");
    return rowToDTO(existing);
  }

  const fresh = await findOneForUser(targetId, userId);
  if (!fresh) throw ApiError.notFound("Notification not found");

  const readAt = updated.readAt ?? new Date();
  publishUserNotificationEvent(userId, {
    type: "notification.read",
    targetId,
    readAt: readAt.toISOString(),
  });
  await broadcastUnreadCount(userId);
  return rowToDTO(fresh);
}

export async function markAllNotificationsRead(
  userId: string,
): Promise<UnreadCountDTO> {
  const readAt = await markAllReadForUser(userId);
  publishUserNotificationEvent(userId, {
    type: "notification.read_all",
    readAt: readAt.toISOString(),
  });
  await broadcastUnreadCount(userId);
  return { count: 0 };
}

async function broadcastUnreadCount(userId: string): Promise<void> {
  try {
    const count = await countUnreadForUser(userId);
    publishUserNotificationEvent(userId, {
      type: "notification.unread_count",
      count,
    });
  } catch {
    // Best-effort.
  }
}

function dedupeAndExcludeActor(
  ids: string[],
  actorId: string | null,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id) continue;
    if (actorId && id === actorId) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function notNull<T>(v: T | undefined | null): v is T {
  return v != null;
}

export type { NotificationWithTarget };
