import "server-only";

import { listIssueParticipantUserIds } from "@/server/comments/comment.repository";
import { findIssueById } from "@/server/issues/issue.repository";
import type { SessionEvent } from "@/server/sessions/session.events";

import type { NotificationRule } from "../notification.listener";

// Notifies issue participants when an agent's interactive turn pauses on an
// AskUserQuestion prompt. Fires only on the synthetic
// `session.pending_question` event, which is emitted once per null→pending
// transition — `session.updated` would over-notify (it ticks on every
// status / current-task change).
export const agentQuestionRule: NotificationRule<SessionEvent> = async (
  event,
) => {
  if (event.type !== "session.pending_question") return null;
  const { sessionId, issueId, questionSnippet } = event;

  const recipients = await listIssueParticipantUserIds(issueId);
  if (recipients.length === 0) return null;
  const issue = await findIssueById(issueId);

  return {
    type: "agent_question",
    actorType: "agent",
    subjectType: "session",
    subjectId: sessionId,
    projectId: issue?.projectId ?? null,
    payload: {
      issueId,
      issueKey: issue?.key,
      issueTitle: issue?.title,
      issueKind: issue?.kind,
      sessionId,
      snippet: questionSnippet
        ? questionSnippet.trim().slice(0, 200)
        : undefined,
    },
    recipientUserIds: recipients,
  };
};
