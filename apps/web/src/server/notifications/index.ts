// Side-effect: wires the EventNotificationListener so domain events
// (comment.created, session.run_finished) start producing notifications
// as soon as anything imports from `@/server/notifications`. Idempotent
// via a globalThis flag, so re-imports don't double-subscribe.
import "./listeners";

export {
  createNotification,
  getUnreadCount,
  listNotificationsForUser,
  markAllNotificationsRead,
  markNotificationRead,
  type CreateNotificationInput,
} from "./notification.service";
export {
  subscribeUserNotifications,
  publishUserNotificationEvent,
} from "./notification.events";
export {
  registerChannel,
  type NotificationChannel,
  type NotificationChannelKey,
} from "./notification.dispatcher";
export {
  EventNotificationListener,
  type NotificationRule,
} from "./notification.listener";
