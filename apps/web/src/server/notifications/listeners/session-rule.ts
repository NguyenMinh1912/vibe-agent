import "server-only";

import { listIssueParticipantUserIds } from "@/server/comments/comment.repository";
import { findIssueById } from "@/server/issues/issue.repository";
import type { SessionEvent } from "@/server/sessions/session.events";

import type { NotificationRule } from "../notification.listener";

// Notifies issue participants when an agent run terminates. Only acts on
// the synthetic `session.run_finished` event — `session.updated` fires
// for every status / current-task tick and would over-notify.
export const sessionRunFinishedRule: NotificationRule<SessionEvent> = async (
  event,
) => {
  if (event.type !== "session.run_finished") return null;
  const { sessionId, issueId, status, commentBody } = event;

  const recipients = await listIssueParticipantUserIds(issueId);
  if (recipients.length === 0) return null;
  const issue = await findIssueById(issueId);

  return {
    type: status === "succeeded" ? "session_succeeded" : "session_failed",
    actorType: "system",
    subjectType: "session",
    subjectId: sessionId,
    projectId: issue?.projectId ?? null,
    payload: {
      issueId,
      issueKey: issue?.key,
      issueTitle: issue?.title,
      issueKind: issue?.kind,
      sessionId,
      snippet: commentBody ? commentBody.trim().slice(0, 200) : undefined,
    },
    recipientUserIds: recipients,
  };
};
