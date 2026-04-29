import "server-only";

import type { NewSession } from "@/lib/db/schema/sessions";
import { refreshIssueAgentSnapshot } from "@/server/issues/issue.service";

import { toSessionDTO } from "../session.dto";
import { publishSessionEvent } from "../session.events";
import { updateSession } from "../session.repository";

// Updates the session row and pushes a `session.updated` event to any
// issue-scoped subscribers, so the sessions list can show run-status badges
// in realtime. When the agent run status or current task changes we also
// re-broadcast the parent issue so the project issues list picks up the
// new agent badge / current task without a refresh.
export async function updateSessionAndPublish(
  sessionId: string,
  patch: Partial<NewSession>,
): Promise<void> {
  const updated = await updateSession(sessionId, patch);
  if (!updated) return;
  publishSessionEvent(updated.issueId, {
    type: "session.updated",
    session: toSessionDTO(updated),
  });
  if (
    Object.prototype.hasOwnProperty.call(patch, "agentRunStatus") ||
    Object.prototype.hasOwnProperty.call(patch, "currentTask")
  ) {
    await refreshIssueAgentSnapshot(updated.issueId);
  }
}
