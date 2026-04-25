"use client";

import { Maximize2, Pencil, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import {
  PriorityIcon,
  Sheet,
  SheetContent,
  SheetTitle,
  StatusIcon,
} from "@/components/ui";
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
  projectId: string;
  issues: IssueDTO[];
};

export function IssueDrawer({ projectId, issues }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const issueId = searchParams.get("issue");
  const issue = issueId ? issues.find((i) => i.id === issueId) ?? null : null;
  const open = Boolean(issueId);

  const [editingForId, setEditingForId] = useState<string | null>(null);
  const editing = issueId !== null && editingForId === issueId;

  function startEditing() {
    if (issueId) setEditingForId(issueId);
  }
  function stopEditing() {
    setEditingForId(null);
  }

  function close() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("issue");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <SheetContent
        side="right"
        className="flex flex-col p-0"
        aria-describedby={undefined}
      >
        <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            Issue
          </p>
          <div className="flex items-center gap-1">
            {issue && !editing ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  title="Edit issue"
                  onClick={startEditing}
                >
                  <Pencil className="size-4" />
                  <span className="sr-only">Edit issue</span>
                </Button>
                <Button
                  asChild
                  variant="ghost"
                  size="icon-sm"
                  title="Open full detail"
                >
                  <Link href={`/projects/${projectId}/issues/${issue.id}`}>
                    <Maximize2 className="size-4" />
                    <span className="sr-only">Open full detail</span>
                  </Link>
                </Button>
              </>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={close}
              title="Close"
            >
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </Button>
          </div>
        </div>

        {issue ? (
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {editing ? (
              <>
                <SheetTitle className="sr-only">Edit issue</SheetTitle>
                <EditIssueForm
                  issue={issue}
                  idPrefix="drawer-edit-issue"
                  onCancel={stopEditing}
                  onSaved={() => {
                    stopEditing();
                    router.refresh();
                  }}
                />
              </>
            ) : (
              <>
                <SheetTitle className="text-lg leading-tight">
                  {issue.title}
                </SheetTitle>
                <dl className="grid grid-cols-[6rem_1fr] gap-y-3 text-sm">
                  <dt className="text-muted-foreground">Status</dt>
                  <dd className="flex items-center gap-2">
                    <StatusIcon status={dbStatusToIcon(issue.status)} />
                    <span>{STATUS_LABEL_DB[issue.status]}</span>
                  </dd>
                  <dt className="text-muted-foreground">Priority</dt>
                  <dd className="flex items-center gap-2">
                    <PriorityIcon priority={dbPriorityToIcon(issue.priority)} />
                    <span>{PRIORITY_LABEL_DB[issue.priority]}</span>
                  </dd>
                  <dt className="text-muted-foreground">Updated</dt>
                  <dd>{dateFormat.format(new Date(issue.updatedAt))}</dd>
                  <dt className="text-muted-foreground">Created</dt>
                  <dd>{dateFormat.format(new Date(issue.createdAt))}</dd>
                </dl>
                <div className="space-y-2">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">
                    Description
                  </p>
                  {issue.description ? (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">
                      {issue.description}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No description
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
            <SheetTitle className="text-base">Issue not found</SheetTitle>
            <p>It may have been deleted or moved.</p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
