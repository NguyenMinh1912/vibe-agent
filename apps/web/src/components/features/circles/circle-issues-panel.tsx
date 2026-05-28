"use client";

import { Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { IssueDrawer } from "@/components/features/issues/issue-drawer";
import { STATUS_OPTIONS } from "@/components/features/issues/issue-display";
import { IssuesSection } from "@/components/features/issues/issues-section";
import {
  ApiClientError,
  addIssuesToCircleRequest,
  listCircleIssuesRequest,
  removeIssueFromCircleRequest,
} from "@/lib/api-client";
import type { IssueCircleDTO } from "@/lib/validations/issue-circle-schema";
import type { IssueDTO, IssueStatus } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { AddIssuesToCircleDialog } from "./add-issues-to-circle-dialog";

const PAGE_SIZE = 10;
const STATUS_FILTER_STORAGE_KEY = "vibe-agent:circle-issues-status-filter";
const EMPTY_FILTER: IssueStatus[] = [];

function parseStatusFilter(value: string | null): IssueStatus[] {
  if (!value) return EMPTY_FILTER;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return EMPTY_FILTER;
    const valid: IssueStatus[] = [];
    for (const entry of parsed) {
      if (
        typeof entry === "string" &&
        (STATUS_OPTIONS as readonly string[]).includes(entry) &&
        !valid.includes(entry as IssueStatus)
      ) {
        valid.push(entry as IssueStatus);
      }
    }
    return valid.length > 0 ? valid : EMPTY_FILTER;
  } catch {
    return EMPTY_FILTER;
  }
}

export function CircleIssuesPanel({
  project,
  circle,
  initialIssues,
  total: initialTotal,
}: {
  project: ProjectDTO;
  circle: IssueCircleDTO;
  initialIssues: IssueDTO[];
  total: number;
}) {
  const [issues, setIssues] = useState<IssueDTO[]>(initialIssues);
  const [total, setTotal] = useState<number>(initialTotal);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [statusFilter, setStatusFilterState] =
    useState<IssueStatus[]>(EMPTY_FILTER);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const fetchSeqRef = useRef(0);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const hasMore = issues.length < total;
  const filterSet = useMemo(() => new Set(statusFilter), [statusFilter]);
  const linkedIds = useMemo(() => issues.map((i) => i.id), [issues]);

  // Persisted-filter hydration mirrors ProjectIssuesPanel — keep the
  // circle-page filter state isolated from the project-page key so a
  // user's project filter doesn't bleed into circle pages.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const stored = window.localStorage.getItem(STATUS_FILTER_STORAGE_KEY);
      setStatusFilterState(parseStatusFilter(stored));
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const handleStatusFilterChange = useCallback((next: IssueStatus[]) => {
    setStatusFilterState(next);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        STATUS_FILTER_STORAGE_KEY,
        JSON.stringify(next),
      );
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const initialFetchDoneRef = useRef(false);
  useEffect(() => {
    if (!initialFetchDoneRef.current) {
      initialFetchDoneRef.current = true;
      if (statusFilter.length === 0 && searchQuery.length === 0) return;
    }
    const seq = ++fetchSeqRef.current;
    setRefreshing(true);
    setLoadMoreError(null);
    listCircleIssuesRequest({
      projectId: project.id,
      circleId: circle.id,
      page: 1,
      pageSize: PAGE_SIZE,
      status: statusFilter.length > 0 ? statusFilter : undefined,
      q: searchQuery.length > 0 ? searchQuery : undefined,
    })
      .then((result) => {
        if (seq !== fetchSeqRef.current) return;
        setIssues(result.items);
        setTotal(result.total);
        setPage(1);
        setSearchError(null);
      })
      .catch((err) => {
        if (seq !== fetchSeqRef.current) return;
        const message =
          err instanceof ApiClientError || err instanceof Error
            ? err.message
            : "Failed to load issues";
        if (err instanceof ApiClientError && err.code === "BAD_REQUEST") {
          setSearchError(message);
        } else {
          setLoadMoreError(message);
        }
      })
      .finally(() => {
        if (seq !== fetchSeqRef.current) return;
        setRefreshing(false);
      });
  }, [project.id, circle.id, statusFilter, searchQuery, refreshTick]);

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const next = await listCircleIssuesRequest({
        projectId: project.id,
        circleId: circle.id,
        page: page + 1,
        pageSize: PAGE_SIZE,
        status: statusFilter.length > 0 ? statusFilter : undefined,
        q: searchQuery.length > 0 ? searchQuery : undefined,
      });
      setIssues((prev) => {
        const seen = new Set(prev.map((i) => i.id));
        return [...prev, ...next.items.filter((i) => !seen.has(i.id))];
      });
      setTotal(next.total);
      setPage((p) => p + 1);
    } catch (err) {
      const message =
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Failed to load more issues";
      setLoadMoreError(message);
    } finally {
      setLoadingMore(false);
    }
  }

  // Newly-created issues from the section's "New issue" button get
  // auto-attached to this circle so the user doesn't have to make a
  // second trip through the picker dialog.
  const handleIssueCreated = useCallback(
    async (issue: IssueDTO) => {
      const matchesFilter =
        filterSet.size === 0 || filterSet.has(issue.status);
      try {
        await addIssuesToCircleRequest(project.id, circle.id, [issue.id]);
      } catch (err) {
        setActionError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to attach issue to circle",
        );
        return;
      }
      if (!matchesFilter) {
        // Refresh so the server filter applies consistently.
        triggerRefresh();
        return;
      }
      setIssues((prev) => {
        if (prev.some((i) => i.id === issue.id)) return prev;
        setTotal((t) => t + 1);
        return [issue, ...prev];
      });
    },
    [project.id, circle.id, filterSet, triggerRefresh],
  );

  const handleIssueUpdate = useCallback((updated: IssueDTO) => {
    setIssues((prev) =>
      prev.map((i) => (i.id === updated.id ? { ...i, ...updated } : i)),
    );
  }, []);

  const handleAdded = useCallback(
    (addedIds: string[]) => {
      if (addedIds.length === 0) return;
      // The picker doesn't return full DTOs, so refetch to pick up the
      // newly-linked issues with their agent snapshots etc.
      triggerRefresh();
    },
    [triggerRefresh],
  );

  const handleRemove = useCallback(
    async (issue: IssueDTO) => {
      setActionError(null);
      // Optimistic — the API call below will roll back on failure.
      setIssues((prev) => prev.filter((i) => i.id !== issue.id));
      setTotal((t) => Math.max(0, t - 1));
      try {
        await removeIssueFromCircleRequest(project.id, circle.id, issue.id);
      } catch (err) {
        setActionError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to remove issue from circle",
        );
        triggerRefresh();
      }
    },
    [project.id, circle.id, triggerRefresh],
  );

  return (
    <IssueDrawer
      project={project}
      issues={issues}
      onIssueUpdate={handleIssueUpdate}
    >
      {actionError ? (
        <p className="text-sm text-destructive" role="alert">
          {actionError}
        </p>
      ) : null}
      <IssuesSection
        project={project}
        issues={issues}
        total={total}
        hasMore={hasMore}
        loadingMore={loadingMore}
        loadMoreError={loadMoreError}
        statusFilter={statusFilter}
        onStatusFilterChange={handleStatusFilterChange}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        searchError={searchError}
        refreshing={refreshing}
        onLoadMore={handleLoadMore}
        onIssueCreated={handleIssueCreated}
        onIssueUpdate={handleIssueUpdate}
        countLabelOverride={`${total} ${
          total === 1 ? "issue" : "issues"
        } in circle`}
        rowSecondaryAction={{
          label: "Remove from circle",
          onSelect: handleRemove,
        }}
        headerExtras={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="size-3.5" />
            Add issues
          </Button>
        }
      />
      <AddIssuesToCircleDialog
        open={addOpen}
        projectId={project.id}
        circleId={circle.id}
        existingIssueIds={linkedIds}
        onOpenChange={setAddOpen}
        onAdded={handleAdded}
      />
    </IssueDrawer>
  );
}
