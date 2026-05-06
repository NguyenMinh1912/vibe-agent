import "server-only";

import type { EventBus } from "@/server/events/event-bus";

import { createNotification, type CreateNotificationInput } from "./notification.service";

// A rule inspects a single event and decides whether (and how) it should
// produce a notification. Returning `null` means "this event isn't worth
// notifying about" — the listener simply skips it. Async is supported
// because rules typically need to look up recipients or other context
// from the database.
export type NotificationRule<TEvent> = (
  event: TEvent,
) => Promise<CreateNotificationInput | null> | CreateNotificationInput | null;

// Wrapper that owns the lifecycle of multiple event-bus subscriptions
// and routes every emission through a per-bus rule. Use `bind` to attach
// a rule to a bus, and `detach` to drop all subscriptions (mainly for
// shutdown / hot-reload). Rule errors and notification-creation errors
// are caught and logged so a single bad rule can't break the bus.
export class EventNotificationListener {
  private readonly unsubscribers: Array<() => void> = [];

  bind<TEvent>(bus: EventBus<TEvent>, rule: NotificationRule<TEvent>): this {
    const unsub = bus.subscribeAll((_key, event) => {
      void this.dispatch(rule, event);
    });
    this.unsubscribers.push(unsub);
    return this;
  }

  // Drop every subscription this listener owns. Idempotent.
  detach(): void {
    while (this.unsubscribers.length > 0) {
      const unsub = this.unsubscribers.pop();
      try {
        unsub?.();
      } catch {
        // best-effort; one bad unsubscribe shouldn't strand the rest.
      }
    }
  }

  private async dispatch<TEvent>(
    rule: NotificationRule<TEvent>,
    event: TEvent,
  ): Promise<void> {
    try {
      const input = await rule(event);
      if (!input) return;
      await createNotification(input);
    } catch (err) {
      console.error("Notification rule failed", err);
    }
  }
}
