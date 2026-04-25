"use client";

import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PriorityIcon, StatusIcon } from "@/components/ui";
import { Button } from "@/components/ui/button";
import type { IssueDTO } from "@/lib/validations/issue-schema";

import { EditIssueForm } from "./edit-issue-form";
import {
  PRIORITY_LABEL_DB,
  STATUS_LABEL_DB,
  dbPriorityToIcon,
  dbStatusToIcon,
} from "./issue-display";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

type Props = {
  issue: IssueDTO;
};

export function IssueDetailView({ issue: initial }: Props) {
  const router = useRouter();
  const [issue, setIssue] = useState<IssueDTO>(initial);
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <section className="space-y-4">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Edit issue
        </h2>
        <EditIssueForm
          issue={issue}
          idPrefix="detail-edit-issue"
          onCancel={() => setEditing(false)}
          onSaved={(updated) => {
            setIssue(updated);
            setEditing(false);
            router.refresh();
          }}
        />
      </section>
    );
  }

  return (
    <>
      <header className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {issue.title}
          </h1>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setEditing(true)}
          >
            <Pencil className="size-4" />
            Edit
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span className="flex items-center gap-2">
            <StatusIcon status={dbStatusToIcon(issue.status)} />
            {STATUS_LABEL_DB[issue.status]}
          </span>
          <span className="flex items-center gap-2">
            <PriorityIcon priority={dbPriorityToIcon(issue.priority)} />
            {PRIORITY_LABEL_DB[issue.priority]}
          </span>
          <span className="text-muted-foreground">
            Updated {dateFormat.format(new Date(issue.updatedAt))}
          </span>
        </div>
      </header>

      <section className="space-y-2">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Description
        </h2>
        {issue.description ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {issue.description}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No description</p>
        )}
      </section>
    </>
  );
}
