"use client";

import { LayoutGrid, List as ListIcon, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import type { IssueDTO, IssueStatus } from "@/lib/validations/issue-schema";
import { cn } from "@/lib/utils";

import { STATUS_OPTIONS } from "./issue-display";
import { IssueKanban } from "./issue-kanban";
import { IssueList } from "./issue-list";
import { NewIssueButton } from "./new-issue-button";
import { StatusFilter } from "./status-filter";

type ViewMode = "list" | "kanban";

const VIEW_STORAGE_KEY = "vibe-agent:issues-view-mode";
const STATUS_FILTER_STORAGE_KEY = "vibe-agent:issues-status-filter";

function parseView(value: string | null): ViewMode {
  return value === "kanban" ? "kanban" : "list";
}

function parseStatusFilter(value: string | null): Set<IssueStatus> {
  if (!value) return new Set();
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return new Set();
    const valid = new Set<IssueStatus>();
    for (const entry of parsed) {
      if (
        typeof entry === "string" &&
        (STATUS_OPTIONS as readonly string[]).includes(entry)
      ) {
        valid.add(entry as IssueStatus);
      }
    }
    return valid;
  } catch {
    return new Set();
  }
}

export function IssuesSection({
  projectId,
  issues,
  total,
  hasMore = false,
  loadingMore = false,
  loadMoreError = null,
  onLoadMore,
  onIssueCreated,
}: {
  projectId: string;
  issues: IssueDTO[];
  total: number;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMoreError?: string | null;
  onLoadMore?: () => void;
  onIssueCreated?: (issue: IssueDTO) => void;
}) {
  const [view, setViewState] = useState<ViewMode>("list");
  const [statusFilter, setStatusFilterState] = useState<Set<IssueStatus>>(
    () => new Set(),
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const storedView = window.localStorage.getItem(VIEW_STORAGE_KEY);
      setViewState(parseView(storedView));
    } catch {
      // Ignore storage failures (private mode, quota, etc.).
    }
    try {
      const storedFilter = window.localStorage.getItem(
        STATUS_FILTER_STORAGE_KEY,
      );
      setStatusFilterState(parseStatusFilter(storedFilter));
    } catch {
      // Ignore storage failures (private mode, quota, etc.).
    }
  }, []);

  function setView(next: ViewMode) {
    if (next === view) return;
    setViewState(next);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures (private mode, quota, etc.).
    }
  }

  function setStatusFilter(next: Set<IssueStatus>) {
    setStatusFilterState(next);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        STATUS_FILTER_STORAGE_KEY,
        JSON.stringify(Array.from(next)),
      );
    } catch {
      // Ignore storage failures (private mode, quota, etc.).
    }
  }

  const filteredIssues = useMemo(() => {
    if (statusFilter.size === 0) return issues;
    return issues.filter((issue) => statusFilter.has(issue.status));
  }, [issues, statusFilter]);

  const filterActive = statusFilter.size > 0;
  const visibleCount = filteredIssues.length;
  const countLabel = filterActive
    ? `${visibleCount} of ${total} ${total === 1 ? "issue" : "issues"}`
    : `${total} ${total === 1 ? "issue" : "issues"}`;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">
          {countLabel}
        </h2>
        <div className="flex items-center gap-2">
          <StatusFilter selected={statusFilter} onChange={setStatusFilter} />
          <div
            role="tablist"
            aria-label="Issue view mode"
            className="inline-flex h-8 items-center rounded-md bg-muted/40 p-1"
          >
            <ViewToggleButton
              active={view === "list"}
              onClick={() => setView("list")}
              label="List"
              icon={<ListIcon className="size-3.5" />}
            />
            <ViewToggleButton
              active={view === "kanban"}
              onClick={() => setView("kanban")}
              label="Kanban"
              icon={<LayoutGrid className="size-3.5" />}
            />
          </div>
          <NewIssueButton
            projectId={projectId}
            size="sm"
            onCreated={onIssueCreated}
          />
        </div>
      </div>

      {view === "kanban" ? (
        <IssueKanban issues={filteredIssues} />
      ) : filterActive && filteredIssues.length === 0 && issues.length > 0 ? (
        <div className="rounded-lg border border-dashed border-border/60 bg-muted/20 p-8 text-center text-sm text-muted-foreground">
          No issues match the selected status filter.
        </div>
      ) : (
        <>
          <IssueList issues={filteredIssues} />
          {hasMore && onLoadMore ? (
            <div className="flex flex-col items-center gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onLoadMore}
                disabled={loadingMore}
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    Loading…
                  </>
                ) : (
                  `Load more (${total - issues.length} remaining)`
                )}
              </Button>
              {loadMoreError ? (
                <p className="text-xs text-destructive" role="alert">
                  {loadMoreError}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

function ViewToggleButton({
  active,
  onClick,
  label,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-background text-foreground shadow-sm"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      {label}
    </button>
  );
}
