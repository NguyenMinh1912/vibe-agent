import "server-only";

import type { Notification, NotificationTarget } from "@/lib/db/schema/notifications";
import type { NotificationDTO } from "@/lib/validations/notification-schema";

// Channel keys are pinned to the DB enum; adding a new channel = extend
// the enum and register a NotificationChannel implementation here.
export type NotificationChannelKey = NotificationTarget["channel"];

export interface NotificationChannel {
  readonly key: NotificationChannelKey;
  // Hook for future per-user preferences. Channels can return false to
  // skip delivery for this user/type combo without touching the dispatcher.
  isEnabledFor(args: {
    userId: string;
    type: Notification["type"];
  }): Promise<boolean> | boolean;
  // Throws on failure — the dispatcher records the error against the
  // target row and continues with the next channel/target.
  deliver(args: {
    target: NotificationTarget;
    notification: Notification;
    dto: NotificationDTO;
  }): Promise<void>;
}

const channels = new Map<NotificationChannelKey, NotificationChannel>();

export function registerChannel(channel: NotificationChannel): void {
  channels.set(channel.key, channel);
}

export function getChannel(
  key: NotificationChannelKey,
): NotificationChannel | undefined {
  return channels.get(key);
}

export function listChannels(): NotificationChannel[] {
  return [...channels.values()];
}
