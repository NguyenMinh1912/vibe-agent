import "server-only";

import { publishUserNotificationEvent } from "../notification.events";
import type { NotificationChannel } from "../notification.dispatcher";

// Pushes notifications down the existing multiplexed WebSocket. A
// `notification.created` event reaches every browser tab the user has
// subscribed to `user-notifications` from. Offline subscribers don't
// fail delivery — the persisted `notification_targets` row is the
// canonical record they'll see on next page load.
export const websocketChannel: NotificationChannel = {
  key: "websocket",
  isEnabledFor() {
    return true;
  },
  async deliver({ target, dto }) {
    publishUserNotificationEvent(target.userId, {
      type: "notification.created",
      notification: dto,
    });
  },
};
