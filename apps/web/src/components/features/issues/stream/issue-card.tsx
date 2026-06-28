"use client";

import { cn } from "@/lib/utils";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { useInlineIssue } from "../inline-issue-fields";

import { IssueCardBody } from "./issue-card-body";
import { IssueCardHeader } from "./issue-card-header";

type Props = {
  issue: IssueDTO;
  project: ProjectDTO;
  open: boolean;
  // True when cards live in a multi-column grid. Caps the card height and
  // makes the body scroll while the header (title row) stays pinned
  // (VIBE-290 / VIBE-292).
  gridMode?: boolean;
  // When true, the body opens on the Details tab instead of the page-wide
  // default tab — used for freshly created issues.
  forceDetailsTab?: boolean;
  onToggle: () => void;
  onIssueUpdate?: (next: IssueDTO) => void;
  onDeleted?: (deletedIds: string[]) => void;
};

export function IssueCard({
  issue: initial,
  project,
  open,
  gridMode = false,
  forceDetailsTab = false,
  onToggle,
  onIssueUpdate,
  onDeleted,
}: Props) {
  const { issue, error, save, cleanupDialog } = useInlineIssue(initial);

  const constrainHeight = gridMode && open;
  const handleSave = async (patch: Parameters<typeof save>[0]) => {
    const ok = await save(patch);
    if (ok) onIssueUpdate?.({ ...issue, ...patch } as IssueDTO);
    return ok;
  };

  return (
    <article
      aria-labelledby={`card-${issue.id}-title`}
      className={cn(
        "flex flex-col rounded-lg border border-border/60 bg-card text-card-foreground shadow-sm",
        constrainHeight && "h-[32rem] overflow-hidden",
      )}
    >
      <IssueCardHeader
        issue={issue}
        open={open}
        onToggle={onToggle}
        onSave={handleSave}
      />
      {open ? (
        <div
          id={`card-${issue.id}-body`}
          className={cn(constrainHeight && "min-h-0 flex-1 overflow-y-auto")}
        >
          <IssueCardBody
            issue={issue}
            project={project}
            forceDetailsTab={forceDetailsTab}
            onSave={handleSave}
            onIssueUpdate={onIssueUpdate}
            onDeleted={onDeleted}
          />
        </div>
      ) : null}
      {error ? (
        <p className="px-4 pb-3 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {cleanupDialog}
    </article>
  );
}
