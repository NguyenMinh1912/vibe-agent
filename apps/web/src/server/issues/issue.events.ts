import "server-only";

import type { IssueDTO } from "@/lib/validations/issue-schema";

export type IssueEvent =
  | { type: "issue.created"; issue: IssueDTO }
  | { type: "issue.updated"; issue: IssueDTO }
  | { type: "issue.deleted"; issueId: string };

type Listener = (event: IssueEvent) => void;

// Pin to globalThis so the custom server (tsx) and Next.js module contexts
// share one map — otherwise publishIssueEvent (API route context) and
// subscribeProjectIssues (WS server context) talk to different instances.
const g = globalThis as typeof globalThis & {
  __vibeIssueListeners?: Map<string, Set<Listener>>;
};
if (!g.__vibeIssueListeners) g.__vibeIssueListeners = new Map();
const listeners = g.__vibeIssueListeners;

export function subscribeProjectIssues(
  projectId: string,
  listener: Listener,
): () => void {
  let set = listeners.get(projectId);
  if (!set) {
    set = new Set();
    listeners.set(projectId, set);
  }
  set.add(listener);
  return () => {
    const s = listeners.get(projectId);
    if (!s) return;
    s.delete(listener);
    if (s.size === 0) listeners.delete(projectId);
  };
}

export function publishIssueEvent(
  projectId: string,
  event: IssueEvent,
): void {
  const set = listeners.get(projectId);
  if (!set) return;
  for (const fn of set) {
    try {
      fn(event);
    } catch {
      // swallow listener errors
    }
  }
}
