"use client";

import { Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { StatusIcon } from "@/components/ui/status-icon";
import {
  ApiClientError,
  addIssuesToCircleRequest,
  listIssuesRequest,
} from "@/lib/api-client";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import { cn } from "@/lib/utils";

import { dbStatusToIcon } from "../issues/issue-display";

const PAGE_SIZE = 50;

type Props = {
  open: boolean;
  projectId: string;
  circleId: string;
  // Issue ids already linked to this circle — those rows are disabled in
  // the picker so the user can't double-add them.
  existingIssueIds: string[];
  onOpenChange: (open: boolean) => void;
  onAdded?: (addedIds: string[]) => void;
};

export function AddIssuesToCircleDialog({
  open,
  projectId,
  circleId,
  existingIssueIds,
  onOpenChange,
  onAdded,
}: Props) {
  const [search, setSearch] = useState("");
  const [issues, setIssues] = useState<IssueDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  const existing = useMemo(
    () => new Set(existingIssueIds),
    [existingIssueIds],
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    listIssuesRequest({
      projectId,
      page: 1,
      pageSize: PAGE_SIZE,
      q: search.trim().length > 0 ? search : undefined,
    })
      .then((res) => {
        if (cancelled) return;
        setIssues(res.items);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError || err instanceof Error
            ? err.message
            : "Failed to load issues",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, projectId, search]);

  function reset() {
    setSelected(new Set());
    setSearch("");
    setError(null);
  }

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    if (!next) reset();
    onOpenChange(next);
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSubmit() {
    if (selected.size === 0) {
      onOpenChange(false);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await addIssuesToCircleRequest(
        projectId,
        circleId,
        Array.from(selected),
      );
      onOpenChange(false);
      reset();
      onAdded?.(result.added);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to add issues",
      );
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add issues to circle</DialogTitle>
          <DialogDescription>
            Select issues from this project to link to the circle.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              placeholder="Search by title or key…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
          <div className="max-h-80 overflow-y-auto rounded-md border border-border/60">
            {loading ? (
              <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                Loading issues…
              </div>
            ) : error ? (
              <p className="px-3 py-4 text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : issues.length === 0 ? (
              <p className="px-3 py-4 text-sm text-muted-foreground">
                No issues found.
              </p>
            ) : (
              <ul>
                {issues.map((issue) => {
                  const alreadyLinked = existing.has(issue.id);
                  const isSelected = selected.has(issue.id);
                  return (
                    <li
                      key={issue.id}
                      className={cn(
                        "flex items-center gap-3 border-b border-border/40 px-3 py-2 last:border-b-0",
                        alreadyLinked
                          ? "opacity-50"
                          : "cursor-pointer hover:bg-muted/40",
                        isSelected && "bg-muted/60",
                      )}
                      onClick={() => {
                        if (!alreadyLinked) toggle(issue.id);
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={alreadyLinked || isSelected}
                        disabled={alreadyLinked}
                        onChange={() => toggle(issue.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="size-4 cursor-pointer rounded border-border accent-primary"
                      />
                      <StatusIcon status={dbStatusToIcon(issue.status)} />
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">
                        {issue.key}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {issue.title}
                      </span>
                      {alreadyLinked ? (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          Linked
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => handleOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || selected.size === 0}
          >
            {submitting
              ? "Adding…"
              : selected.size > 0
                ? `Add ${selected.size} ${selected.size === 1 ? "issue" : "issues"}`
                : "Add"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
