"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

import { IssueTypeIcon } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { formatDateShort } from "@/lib/date-format";
import { cn } from "@/lib/utils";
import type { IssueDTO, UpdateIssueInput } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { AgentStatusIndicator } from "../agent-status-indicator";
import { CreatePrButton } from "../create-pr-button";
import { DeleteIssueDialog } from "../delete-issue-dialog";
import { GitDiffButton } from "../git-diff/git-diff-button";
import {
  InlinePriority,
  InlineStatus,
  InlineTitle,
  InlineType,
} from "../inline-issue-fields";
import { OpenInTerminalButton } from "../open-in-terminal-button";
import { OpenInVSCodeButton } from "../open-in-vscode-button";
import { OpenOnlineEditorButton } from "../open-online-editor-button";
import { PreviewButton } from "../preview-button";
import { findIssueType, useProjectIssueTypes } from "../use-project-issue-types";

type Props = {
  issue: IssueDTO;
  project: ProjectDTO;
  open: boolean;
  onToggle: () => void;
  onSave: (patch: UpdateIssueInput) => Promise<boolean> | void;
  onIssueUpdate?: (next: IssueDTO) => void;
  onDeleted?: (deletedIds: string[]) => void;
};

export function IssueCardHeader({
  issue,
  project,
  open,
  onToggle,
  onSave,
  onIssueUpdate,
  onDeleted,
}: Props) {
  const issueTypes = useProjectIssueTypes(issue.projectId);
  const issueType = findIssueType(issueTypes, issue.typeId);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <header className="space-y-2 border-b border-border/60 px-4 py-3">
      {/* Row 1: identity + collapse toggle. Clicking anywhere in the row
          (except interactive children) toggles open/closed. */}
      <div className="flex min-w-0 items-center gap-2">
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
        {issue.agent?.hasPendingQuestion ? (
          <span
            title="Agent is waiting for your answer"
            aria-label="Agent is waiting for your answer"
            className="flex shrink-0 items-center"
          >
            <span
              aria-hidden
              className="size-2 animate-pulse rounded-full bg-amber-500"
            />
          </span>
        ) : null}
      </div>

      {/* Row 2: inline-editable status / priority / type + agent + updated. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <InlineStatus
          value={issue.status}
          onSave={async (status) => Boolean(await onSave({ status }))}
        />
        <InlinePriority
          value={issue.priority}
          onSave={async (priority) => Boolean(await onSave({ priority }))}
        />
        <InlineType
          value={issue.typeId}
          issueTypes={issueTypes}
          onSave={async (typeId) => Boolean(await onSave({ typeId }))}
        />
        <AgentStatusIndicator
          agent={issue.agent}
          className="max-w-[12rem] sm:max-w-[20rem]"
        />
        <span className="ml-auto shrink-0 whitespace-nowrap">
          Updated {formatDateShort(issue.updatedAt)}
        </span>
      </div>

      {/* Row 3: quick actions — same set the drawer toolbar exposes so
          users can drive an issue end-to-end without opening anything. */}
      <div className="-mr-1 flex min-w-0 items-center gap-1 overflow-x-auto pl-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <PreviewButton issueId={issue.id} project={project} />
        <GitDiffButton issueId={issue.id} />
        <CreatePrButton
          issueId={issue.id}
          projectId={project.id}
          defaultTitle={issue.title}
          defaultBody={issue.description ?? ""}
          existingPrUrl={issue.prUrl}
          prCreationStatus={issue.prCreationStatus}
          prCreationError={issue.prCreationError}
          onCreated={(url) => onIssueUpdate?.({ ...issue, prUrl: url })}
        />
        <OpenOnlineEditorButton projectId={project.id} issueId={issue.id} />
        <OpenInVSCodeButton issueId={issue.id} />
        <OpenInTerminalButton issueId={issue.id} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn(
            "ml-auto h-7 text-xs text-muted-foreground hover:text-destructive",
          )}
          onClick={() => setDeleteOpen(true)}
        >
          Delete
        </Button>
      </div>

      <DeleteIssueDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        issueIds={[issue.id]}
        issueTitle={issue.title}
        onDeleted={(ids) => {
          setDeleteOpen(false);
          onDeleted?.(ids);
        }}
      />
    </header>
  );
}
