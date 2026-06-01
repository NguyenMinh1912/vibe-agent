"use client";

import { ChevronDown, ChevronRight } from "lucide-react";

import { IssueTypeIcon } from "@/components/ui";
import type { IssueDTO, UpdateIssueInput } from "@/lib/validations/issue-schema";

import { AgentDocCountBadge } from "../agent-doc-count-badge";
import { AgentStatusIndicator } from "../agent-status-indicator";
import { InlineStatus, InlineTitle } from "../inline-issue-fields";
import { findIssueType, useProjectIssueTypes } from "../use-project-issue-types";

type Props = {
  issue: IssueDTO;
  open: boolean;
  onToggle: () => void;
  onSave: (patch: UpdateIssueInput) => Promise<boolean> | void;
};

// VIBE-292: header collapses to a single row — title / key / status / agent
// status — and stays sticky so the rest of the card can scroll underneath.
export function IssueCardHeader({ issue, open, onToggle, onSave }: Props) {
  const issueTypes = useProjectIssueTypes(issue.projectId);
  const issueType = findIssueType(issueTypes, issue.typeId);

  return (
    <header className="flex min-w-0 items-center gap-2 border-b border-border/60 px-4 py-2.5">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={`card-${issue.id}-body`}
        aria-label={open ? "Collapse card" : "Expand card"}
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {open ? (
          <ChevronDown className="size-4" />
        ) : (
          <ChevronRight className="size-4" />
        )}
      </button>
      {issueType ? (
        <IssueTypeIcon
          icon={issueType.icon}
          color={issueType.color}
          name={issueType.name}
          size={14}
        />
      ) : null}
      <span className="shrink-0 font-mono text-xs text-muted-foreground">
        {issue.key}
      </span>
      <div
        id={`card-${issue.id}-title`}
        className="min-w-0 flex-1 truncate text-sm font-semibold"
      >
        <InlineTitle
          value={issue.title}
          onSave={async (title) => Boolean(await onSave({ title }))}
          className="block w-full truncate"
        />
      </div>
      <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
        <InlineStatus
          value={issue.status}
          onSave={async (status) => Boolean(await onSave({ status }))}
        />
        <AgentStatusIndicator
          agent={issue.agent}
          className="max-w-[10rem] md:max-w-[14rem]"
        />
        <AgentDocCountBadge count={issue.agentDocCount} />
        {issue.agent?.hasPendingQuestion ? (
          <span
            title="Agent is waiting for your answer"
            aria-label="Agent is waiting for your answer"
            className="flex items-center"
          >
            <span
              aria-hidden
              className="size-2 animate-pulse rounded-full bg-amber-500"
            />
          </span>
        ) : null}
      </div>
    </header>
  );
}
