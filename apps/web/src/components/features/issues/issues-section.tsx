"use client";

import { LayoutGrid, LayoutList, List as ListIcon, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { IssueDTO, IssueStatus } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";
import { cn } from "@/lib/utils";

import { IssueKanban } from "./issue-kanban";
import { IssueList } from "./issue-list";
import { IssueSearchInput } from "./issue-search-input";
import {
  ALL_VIEW_ID,
  IssueViewTabs,
  type SelectedView,
} from "./issue-view-tabs";
import { NewIssueButton } from "./new-issue-button";
import { StatusFilter } from "./status-filter";
import { IssueCardTabToggle } from "./stream/issue-card-tab-toggle";
import {
  DEFAULT_STREAM_COLUMNS,
  STREAM_COLUMNS_STORAGE_KEY,
  StreamColumnsToggle,
  parseStreamColumns,
  type StreamColumns,
} from "./stream/stream-columns-toggle";
import { StreamView } from "./stream/stream-view";
import { useIssueCardTab } from "./stream/use-issue-card-tab";

type ViewMode = "list" | "kanban" | "stream";

const VIEW_STORAGE_KEY = "vibe-agent:issues-view-mode";

function parseView(value: string | null): ViewMode {
  if (value === "kanban") return "kanban";
  if (value === "stream") return "stream";
  return "list";
}

export function IssuesSection({
  project,
  issues,
  total,
  hasMore = false,
  loadingMore = false,
  loadMoreError = null,
  statusFilter,
  onStatusFilterChange,
  searchQuery,
  onSearchQueryChange,
  searchError = null,
  refreshing = false,
  initialLoading = false,
  onLoadMore,
  onIssueCreated,
  onIssueUpdate,
  newIssueIds,
  selectedViewId = ALL_VIEW_ID,
  onViewSelect,
  countLabelOverride,
  rowSecondaryAction,
  headerExtras,
}: {
  project: ProjectDTO;
  issues: IssueDTO[];
  total: number;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMoreError?: string | null;
  statusFilter: IssueStatus[];
  onStatusFilterChange: (next: IssueStatus[]) => void;
  searchQuery: string;
  onSearchQueryChange: (next: string) => void;
  searchError?: string | null;
  refreshing?: boolean;
  // True while a persisted filter is being applied on mount but the matching
  // issues haven't loaded yet. Renders a skeleton instead of the stale,
  // unfiltered SSR list so cached views don't flash every ticket first.
  initialLoading?: boolean;
  onLoadMore?: () => void;
  onIssueCreated?: (issue: IssueDTO) => void;
  onIssueUpdate?: (issue: IssueDTO) => void;
  // Stream view only: IDs of issues just created via "New issue", whose cards
  // should open on the Details tab rather than the page-wide default.
  newIssueIds?: Set<string>;
  selectedViewId?: string;
  onViewSelect?: (view: SelectedView) => void;
  // Replaces the default "N issues" label (e.g. circle pages prefer
  // "N issues in circle"). When provided, the original count text is
  // dropped entirely.
  countLabelOverride?: string;
  // Forwarded to IssueList → IssueRow so circle pages can offer
  // "Remove from circle" without forking the row component.
  rowSecondaryAction?: {
    label: string;
    onSelect: (issue: IssueDTO) => void;
  };
  // Extra controls rendered next to the New issue button (e.g. an
  // "Add issues" button on the circle page).
  headerExtras?: React.ReactNode;
}) {
  const [view, setViewState] = useState<ViewMode>("list");
  const [streamColumns, setStreamColumnsState] = useState<StreamColumns>(
    DEFAULT_STREAM_COLUMNS,
  );
  const { defaultTab, setDefaultTab } = useIssueCardTab();

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const storedView = window.localStorage.getItem(VIEW_STORAGE_KEY);
      setViewState(parseView(storedView));
      const storedColumns = window.localStorage.getItem(
        STREAM_COLUMNS_STORAGE_KEY,
      );
      setStreamColumnsState(parseStreamColumns(storedColumns));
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

  function setStreamColumns(next: StreamColumns) {
    if (next === streamColumns) return;
    setStreamColumnsState(next);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STREAM_COLUMNS_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures.
    }
  }

  const filterActive = statusFilter.length > 0;
  const searchActive = searchQuery.length > 0;
  const countLabel =
    countLabelOverride ?? `${total} ${total === 1 ? "issue" : "issues"}`;
  const filterSelection = new Set(statusFilter);

  // In kanban mode the section becomes a flex column so the board can claim
  // the remaining viewport height via `flex-1`. List mode keeps natural flow
  // so the page scrolls normally when many rows are loaded.
  return (
    <section
      className={cn(
        view === "kanban"
          ? "flex min-h-0 flex-1 flex-col gap-3"
          : "space-y-3",
      )}
    >
      {onViewSelect ? (
        <IssueViewTabs
          projectId={project.id}
          selectedId={selectedViewId}
          onSelect={onViewSelect}
          currentJql={searchQuery}
        />
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">
          {countLabel}
          {refreshing ? (
            <Loader2 className="ml-2 inline size-3 animate-spin align-[-2px]" />
          ) : null}
        </h2>
        <div className="flex flex-1 flex-wrap items-start justify-end gap-2">
          <div className="min-w-[14rem] max-w-md flex-1">
            <IssueSearchInput
              value={searchQuery}
              onChange={onSearchQueryChange}
              serverError={searchError}
            />
          </div>
          <StatusFilter
            selected={filterSelection}
            onChange={(next) => onStatusFilterChange(Array.from(next))}
          />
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
            <ViewToggleButton
              active={view === "stream"}
              onClick={() => setView("stream")}
              label="Stream"
              icon={<LayoutList className="size-3.5" />}
            />
          </div>
          {view === "stream" ? (
            <>
              <IssueCardTabToggle
                value={defaultTab}
                onChange={setDefaultTab}
              />
              <StreamColumnsToggle
                value={streamColumns}
                onChange={setStreamColumns}
              />
            </>
          ) : null}
          {headerExtras}
          <NewIssueButton
            projectId={project.id}
            size="sm"
            onCreated={onIssueCreated}
            openAfterCreate={view !== "stream"}
          />
        </div>
      </div>

      {initialLoading ? (
        <IssueListSkeleton />
      ) : view === "kanban" ? (
        <IssueKanban issues={issues} />
      ) : view === "stream" ? (
        <StreamView
          project={project}
          issues={issues}
          total={total}
          columns={streamColumns}
          filterActive={filterActive || searchActive}
          hasMore={hasMore}
          loadingMore={loadingMore}
          loadMoreError={loadMoreError}
          onLoadMore={onLoadMore}
          onIssueUpdate={onIssueUpdate}
          newIssueIds={newIssueIds}
        />
      ) : (filterActive || searchActive) && issues.length === 0 && !refreshing ? (
        <div className="rounded-lg border border-dashed border-border/60 bg-muted/20 p-8 text-center text-sm text-muted-foreground">
          No issues match the current filters.
        </div>
      ) : (
        <>
          <IssueList
            issues={issues}
            rowSecondaryAction={rowSecondaryAction}
          />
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

function IssueListSkeleton() {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading issues">
      <div className="flex h-7 items-center gap-2 px-2 sm:gap-3 sm:px-3">
        <div className="size-4 shrink-0 animate-pulse rounded bg-muted" />
        <div className="h-3 w-40 animate-pulse rounded bg-muted" />
      </div>
      <div className="overflow-hidden rounded-lg border border-border/60">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="flex animate-pulse items-center gap-3 border-b border-border/60 px-3 py-3 last:border-b-0"
          >
            <div className="size-4 shrink-0 rounded bg-muted" />
            <div className="h-3.5 w-16 shrink-0 rounded bg-muted" />
            <div className="h-3.5 min-w-0 flex-1 rounded bg-muted" />
            <div className="h-3.5 w-14 shrink-0 rounded bg-muted" />
          </div>
        ))}
      </div>
    </div>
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
