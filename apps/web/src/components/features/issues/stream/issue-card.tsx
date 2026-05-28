"use client";

import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { useInlineIssue } from "../inline-issue-fields";

import { IssueCardBody } from "./issue-card-body";
import { IssueCardHeader } from "./issue-card-header";

type Props = {
  issue: IssueDTO;
  project: ProjectDTO;
  open: boolean;
  onToggle: () => void;
  onIssueUpdate?: (next: IssueDTO) => void;
  onDeleted?: (deletedIds: string[]) => void;
};

export function IssueCard({
  issue: initial,
  project,
  open,
  onToggle,
  onIssueUpdate,
  onDeleted,
}: Props) {
  const { issue, error, save, cleanupDialog } = useInlineIssue(initial);

  return (
    <article
      aria-labelledby={`card-${issue.id}-title`}
      className="flex flex-col rounded-lg border border-border/60 bg-card text-card-foreground shadow-sm"
    >
      <IssueCardHeader
        issue={issue}
        project={project}
        open={open}
        onToggle={onToggle}
        onSave={async (patch) => {
          const ok = await save(patch);
          if (ok) onIssueUpdate?.({ ...issue, ...patch } as IssueDTO);
          return ok;
        }}
        onIssueUpdate={onIssueUpdate}
        onDeleted={onDeleted}
      />
      {open ? (
        <div id={`card-${issue.id}-body`}>
          <IssueCardBody issue={issue} onSave={save} />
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
