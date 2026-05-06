import "server-only";

import type { NotificationStreamEvent } from "@/lib/validations/notification-schema";

type Listener = (event: NotificationStreamEvent) => void;

// Pin to globalThis so the custom server (tsx) and Next.js module
// contexts share one map — same trick used by the comments / sessions /
// chat event buses. Keyed by userId because a notification's audience
// is always one user.
const g = globalThis as typeof globalThis & {
  __vibeNotificationListeners?: Map<string, Set<Listener>>;
};
if (!g.__vibeNotificationListeners) g.__vibeNotificationListeners = new Map();
const listeners = g.__vibeNotificationListeners;

export function subscribeUserNotifications(
  userId: string,
  listener: Listener,
): () => void {
  let set = listeners.get(userId);
  if (!set) {
    set = new Set();
    listeners.set(userId, set);
  }
  set.add(listener);
  return () => {
    const s = listeners.get(userId);
    if (!s) return;
    s.delete(listener);
    if (s.size === 0) listeners.delete(userId);
  };
}

export function publishUserNotificationEvent(
  userId: string,
  event: NotificationStreamEvent,
): void {
  const set = listeners.get(userId);
  if (!set) return;
  for (const fn of set) {
    try {
      fn(event);
    } catch {
      // swallow listener errors so one bad subscriber can't take the
      // dispatcher down.
    }
  }
}

export function hasUserNotificationListeners(userId: string): boolean {
  const set = listeners.get(userId);
  return Boolean(set && set.size > 0);
}
