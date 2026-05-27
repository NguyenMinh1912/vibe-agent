import "server-only";

import type { NewSession } from "@/lib/db/schema/sessions";
import { refreshIssueAgentSnapshot } from "@/server/issues/issue.service";

import { toSessionDTO } from "../session.dto";
import { publishSessionEvent } from "../session.events";
import {
  findSessionsWithPendingQuestionByIssue,
  findSessionWithAgentById,
  updateSession,
} from "../session.repository";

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
  // Re-read with the agent join so the streamed event keeps the agent's
  // name/icon — without it the live terminal card would revert to a generic
  // "Agent"/bot avatar on every mid-run status/task update.
  const withAgent = await findSessionWithAgentById(sessionId);
  publishSessionEvent(updated.issueId, {
    type: "session.updated",
    session: withAgent
      ? toSessionDTO(withAgent.session, {
          name: withAgent.agentName,
          icon: withAgent.agentIcon,
        })
      : toSessionDTO(updated),
  });
  if (
    Object.prototype.hasOwnProperty.call(patch, "agentRunStatus") ||
    Object.prototype.hasOwnProperty.call(patch, "currentTask") ||
    Object.prototype.hasOwnProperty.call(patch, "pendingQuestionAt")
  ) {
    await refreshIssueAgentSnapshot(updated.issueId);
  }
}

// Clear the pending-question flag on every session of an issue that still
// carries one — the "user has seen it" signal fired when the issue drawer
// or session detail page opens. Each cleared session fans out a
// `session.updated` and refreshes the issue snapshot (so the dot
// disappears live). Idempotent: a no-op when nothing is pending.
export async function markIssueQuestionsSeen(issueId: string): Promise<void> {
  const pending = await findSessionsWithPendingQuestionByIssue(issueId);
  for (const session of pending) {
    await updateSessionAndPublish(session.id, { pendingQuestionAt: null });
  }
}
