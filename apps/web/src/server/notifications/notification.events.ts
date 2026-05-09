import "server-only";

import { createEventBus } from "@/server/events/event-bus";
import type { NotificationStreamEvent } from "@/lib/validations/notification-schema";

// Keyed by userId because a notification's audience is always one user.
const bus = createEventBus<NotificationStreamEvent>(
  "__vibeNotificationListeners",
);

export function subscribeUserNotifications(
  userId: string,
  listener: (event: NotificationStreamEvent) => void,
): () => void {
  return bus.subscribe(userId, listener);
}

export function publishUserNotificationEvent(
  userId: string,
  event: NotificationStreamEvent,
): void {
  bus.publish(userId, event);
}
