import "server-only";

import { createEventBus } from "@/server/events/event-bus";
import type { SessionDTO } from "@/lib/validations/session-schema";

export type SessionEvent =
  | { type: "session.created"; session: SessionDTO }
  | { type: "session.updated"; session: SessionDTO }
  | { type: "session.deleted"; sessionId: string }
  // Fired exactly once when an agent run terminates with a final status.
  // Carries the trimmed finish-comment body so listeners (notifications,
  // analytics, etc.) don't have to refetch it. Distinct from
  // `session.updated` because the latter also fires on every status,
  // current-task, and metadata tick during a run — listeners that only
  // care about completion would otherwise need transition tracking.
  | {
      type: "session.run_finished";
      sessionId: string;
      issueId: string;
      status: "succeeded" | "failed";
      commentBody: string | null;
    };

export const sessionEventBus = createEventBus<SessionEvent>(
  "__vibeSessionListeners",
);

export function subscribeIssueSessions(
  issueId: string,
  listener: (event: SessionEvent) => void,
): () => void {
  return sessionEventBus.subscribe(issueId, listener);
}

export function publishSessionEvent(
  issueId: string,
  event: SessionEvent,
): void {
  sessionEventBus.publish(issueId, event);
}
