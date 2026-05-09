"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import { cn } from "@/lib/utils";

import { DeleteIssueDialog } from "./delete-issue-dialog";
import { IssueRow } from "./issue-row";

export function IssueList({
  issues,
  rowSecondaryAction,
}: {
  issues: IssueDTO[];
  // Forwarded to each IssueRow's dropdown — circle pages use this to
  // surface a "Remove from circle" action above the destructive Delete.
  rowSecondaryAction?: {
    label: string;
    onSelect: (issue: IssueDTO) => void;
  };
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<{
    ids: string[];
    title?: string;
  } | null>(null);

  const allIds = useMemo(() => issues.map((i) => i.id), [issues]);
  const allSelected = allIds.length > 0 && selected.size === allIds.length;
  const someSelected = selected.size > 0 && !allSelected;

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) =>
      prev.size === allIds.length ? new Set() : new Set(allIds),
    );
  }

  function clearSelection() {
    setSelected(new Set());
  }

  function requestDeleteOne(issue: IssueDTO) {
    setPendingDelete({ ids: [issue.id], title: issue.title });
  }

  function requestDeleteSelected() {
    if (selected.size === 0) return;
    setPendingDelete({ ids: Array.from(selected) });
  }

  function handleDeleted(deletedIds: string[]) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of deletedIds) next.delete(id);
      return next;
    });
    router.refresh();
  }

  if (issues.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border/60 bg-muted/20 p-8 text-center text-sm text-muted-foreground">
        No issues yet. Create the first one to get started.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div
        className={cn(
          "flex items-center gap-2 px-2 sm:gap-3 sm:px-3",
          selected.size > 0 ? "h-8" : "h-7",
        )}
      >
        <label className="flex shrink-0 items-center justify-center">
          <input
            type="checkbox"
            aria-label={allSelected ? "Deselect all issues" : "Select all issues"}
            checked={allSelected}
            ref={(el) => {
              if (el) el.indeterminate = someSelected;
            }}
            onChange={toggleAll}
            className="size-4 cursor-pointer rounded border-border accent-primary"
          />
        </label>
        {selected.size > 0 ? (
          <>
            <span className="text-xs text-muted-foreground">
              {selected.size} selected
            </span>
            <div className="ml-auto flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearSelection}
              >
                Clear
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={requestDeleteSelected}
              >
                <Trash2 className="size-3.5" />
                Delete
              </Button>
            </div>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">
            Select issues for bulk actions
          </span>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-border/60">
        {issues.map((issue) => (
          <IssueRow
            key={issue.id}
            issue={issue}
            selected={selected.has(issue.id)}
            onToggleSelect={toggleOne}
            onRequestDelete={requestDeleteOne}
            secondaryAction={rowSecondaryAction}
          />
        ))}
      </div>

      <DeleteIssueDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        issueIds={pendingDelete?.ids ?? []}
        issueTitle={pendingDelete?.title}
        onDeleted={handleDeleted}
      />
    </div>
  );
}
