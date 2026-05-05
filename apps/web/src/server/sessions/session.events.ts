import "server-only";

import type { SessionDTO } from "@/lib/validations/session-schema";

export type SessionEvent =
  | { type: "session.created"; session: SessionDTO }
  | { type: "session.updated"; session: SessionDTO }
  | { type: "session.deleted"; sessionId: string };

type Listener = (event: SessionEvent) => void;

// Pin to globalThis so the custom server (tsx) and Next.js module contexts
// share one map — otherwise publishers (API route context) and
// subscribers (WS server context) talk to different instances.
const g = globalThis as typeof globalThis & {
  __vibeSessionListeners?: Map<string, Set<Listener>>;
};
if (!g.__vibeSessionListeners) g.__vibeSessionListeners = new Map();
const listeners = g.__vibeSessionListeners;

export function subscribeIssueSessions(
  issueId: string,
  listener: Listener,
): () => void {
  let set = listeners.get(issueId);
  if (!set) {
    set = new Set();
    listeners.set(issueId, set);
  }
  set.add(listener);
  return () => {
    const s = listeners.get(issueId);
    if (!s) return;
    s.delete(listener);
    if (s.size === 0) listeners.delete(issueId);
  };
}

export function publishSessionEvent(
  issueId: string,
  event: SessionEvent,
): void {
  const set = listeners.get(issueId);
  if (!set) return;
  for (const fn of set) {
    try {
      fn(event);
    } catch {
      // swallow listener errors
    }
  }
}
