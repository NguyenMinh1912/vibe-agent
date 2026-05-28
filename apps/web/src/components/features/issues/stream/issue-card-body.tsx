"use client";

import { useSessions } from "@/components/features/sessions/use-sessions";
import type { IssueDTO, UpdateIssueInput } from "@/lib/validations/issue-schema";

import { CommentsSection } from "../comments/comments-section";
import { InlineDescription } from "../inline-issue-fields";

type Props = {
  issue: IssueDTO;
  onSave: (patch: UpdateIssueInput) => Promise<boolean> | void;
};

// Mounted only when the parent card is open. Spinning the sessions /
// comments hooks up only on demand keeps a grid of collapsed cards
// cheap — see plan §8.
export function IssueCardBody({ issue, onSave }: Props) {
  const sessions = useSessions(issue.id);

  const liveCliSessions = sessions.sessions.filter(
    (s) =>
      s.agentRuntime === "cli" &&
      s.status === "running" &&
      s.agentRunStatus === "running",
  );

  return (
    <div className="space-y-4 px-4 py-4">
      <div className="space-y-1">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          Description
        </p>
        <InlineDescription
          value={issue.description}
          projectId={issue.projectId}
          onSave={(description) => onSave({ description })}
        />
      </div>

      <CommentsSection
        issueId={issue.id}
        liveCliSessions={liveCliSessions}
        sessionsBusy={sessions.busy}
        onStopSession={(id) => void sessions.stop(id)}
      />
    </div>
  );
}
