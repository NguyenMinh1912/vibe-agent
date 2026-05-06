import "server-only";

import { createEventBus } from "@/server/events/event-bus";
import type { IssueDTO } from "@/lib/validations/issue-schema";

export type IssueEvent =
  | { type: "issue.created"; issue: IssueDTO }
  | { type: "issue.updated"; issue: IssueDTO }
  | { type: "issue.deleted"; issueId: string };

const bus = createEventBus<IssueEvent>("__vibeIssueListeners");

export function subscribeProjectIssues(
  projectId: string,
  listener: (event: IssueEvent) => void,
): () => void {
  return bus.subscribe(projectId, listener);
}

export function publishIssueEvent(
  projectId: string,
  event: IssueEvent,
): void {
  bus.publish(projectId, event);
}
