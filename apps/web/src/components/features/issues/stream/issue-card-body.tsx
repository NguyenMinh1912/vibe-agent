"use client";

import { SessionsSection } from "@/components/features/sessions";
import { useSessions } from "@/components/features/sessions/use-sessions";
import type { IssueDTO, UpdateIssueInput } from "@/lib/validations/issue-schema";

import { CommentsSection } from "../comments/comments-section";
import { IssueDocsSection } from "../docs";
import { InlineDescription } from "../inline-issue-fields";
import { IssuePrSection } from "../issue-pr-section";
import { SubIssuesPanel } from "../sub-issues-panel";

type Props = {
  issue: IssueDTO;
  onSave: (patch: UpdateIssueInput) => Promise<boolean> | void;
};

// Mounted only when the parent card is open. Spinning the sessions /
// comments hooks up only on demand keeps a grid of collapsed cards
// cheap — see plan §8.
export function IssueCardBody({ issue, onSave }: Props) {
  const sessions = useSessions(issue.id);

  // CLI-runtime sessions mid-turn render their interactive terminal inline
  // as the last comment — same behaviour as the drawer. The card disappears
  // when the turn ends and the agent's final comment takes its place.
  const liveCliSessions = sessions.sessions.filter(
    (s) =>
      s.agentRuntime === "cli" &&
      s.status === "running" &&
      s.agentRunStatus === "running",
  );

  return (
    <div className="space-y-5 px-4 py-4">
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

      <IssueDocsSection issueId={issue.id} />
      <SubIssuesPanel parent={issue} />
      <IssuePrSection issue={issue} />
      <SessionsSection issue={issue} controller={sessions} />

      <div className="border-t border-border/60 pt-5">
        <CommentsSection
          issueId={issue.id}
          liveCliSessions={liveCliSessions}
          sessionsBusy={sessions.busy}
          onStopSession={(id) => void sessions.stop(id)}
        />
      </div>
    </div>
  );
}
