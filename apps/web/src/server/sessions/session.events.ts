import "server-only";

import { createEventBus } from "@/server/events/event-bus";
import type { SessionDTO } from "@/lib/validations/session-schema";

export type SessionEvent =
  | { type: "session.created"; session: SessionDTO }
  | { type: "session.updated"; session: SessionDTO }
  | { type: "session.deleted"; sessionId: string };

const bus = createEventBus<SessionEvent>("__vibeSessionListeners");

export function subscribeIssueSessions(
  issueId: string,
  listener: (event: SessionEvent) => void,
): () => void {
  return bus.subscribe(issueId, listener);
}

export function publishSessionEvent(
  issueId: string,
  event: SessionEvent,
): void {
  bus.publish(issueId, event);
}
