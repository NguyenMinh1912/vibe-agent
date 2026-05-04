"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ApiClientError } from "@/lib/api-client/fetch";
import { listIssuesRequest } from "@/lib/api-client/issues";
import type { IssueDTO, IssueStatus } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { STATUS_OPTIONS } from "./issue-display";
import { IssueDrawer } from "./issue-drawer";
import { IssuesSection } from "./issues-section";

const PAGE_SIZE = 10;
const STATUS_FILTER_STORAGE_KEY = "vibe-agent:issues-status-filter";
// Stable empty reference so a no-op hydration doesn't break referential
// equality on `statusFilter` and trigger an extra refetch.
const EMPTY_FILTER: IssueStatus[] = [];

type IssueStreamEvent =
  | { type: "issue.created"; issue: IssueDTO }
  | { type: "issue.updated"; issue: IssueDTO }
  | { type: "issue.deleted"; issueId: string };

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

export function ProjectIssuesPanel({
  project,
  initialIssues,
  total: initialTotal,
}: {
  project: ProjectDTO;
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
  const [refreshing, setRefreshing] = useState(false);
  const fetchSeqRef = useRef(0);

  const hasMore = issues.length < total;
  const filterSet = useMemo(() => new Set(statusFilter), [statusFilter]);

  // Hydrate the persisted filter on mount, then keep localStorage in sync.
  // parseStatusFilter returns the stable EMPTY_FILTER ref for "none stored"
  // so this is a no-op when nothing is persisted.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const stored = window.localStorage.getItem(STATUS_FILTER_STORAGE_KEY);
      setStatusFilterState(parseStatusFilter(stored));
    } catch {
      // Ignore storage failures (private mode, quota, etc.).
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

  // Refetch the first page from the server whenever the SQL filter changes.
  // Skips the very first render so we don't discard the SSR-supplied list.
  const initialFetchDoneRef = useRef(false);
  useEffect(() => {
    if (!initialFetchDoneRef.current) {
      initialFetchDoneRef.current = true;
      // If the hydrated filter is non-empty, fall through to refetch with it.
      if (statusFilter.length === 0) return;
    }
    const seq = ++fetchSeqRef.current;
    setRefreshing(true);
    setLoadMoreError(null);
    listIssuesRequest({
      projectId: project.id,
      page: 1,
      pageSize: PAGE_SIZE,
      status: statusFilter.length > 0 ? statusFilter : undefined,
    })
      .then((result) => {
        if (seq !== fetchSeqRef.current) return;
        setIssues(result.items);
        setTotal(result.total);
        setPage(1);
      })
      .catch((err) => {
        if (seq !== fetchSeqRef.current) return;
        const message =
          err instanceof ApiClientError || err instanceof Error
            ? err.message
            : "Failed to load issues";
        setLoadMoreError(message);
      })
      .finally(() => {
        if (seq !== fetchSeqRef.current) return;
        setRefreshing(false);
      });
  }, [project.id, statusFilter]);

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const next = await listIssuesRequest({
        projectId: project.id,
        page: page + 1,
        pageSize: PAGE_SIZE,
        status: statusFilter.length > 0 ? statusFilter : undefined,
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

  const handleIssueCreated = useCallback(
    (issue: IssueDTO) => {
      // Respect the SQL filter — a freshly created issue may not match.
      if (filterSet.size > 0 && !filterSet.has(issue.status)) return;
      setIssues((prev) => {
        if (prev.some((i) => i.id === issue.id)) return prev;
        setTotal((t) => t + 1);
        return [issue, ...prev];
      });
    },
    [filterSet],
  );

  const handleIssueUpdate = useCallback((updated: IssueDTO) => {
    setIssues((prev) =>
      prev.map((i) => (i.id === updated.id ? { ...i, ...updated } : i)),
    );
  }, []);

  // Subscribe to server-pushed issue events so the list stays live across
  // tabs and across other entry points (PR creation, deletes, status edits).
  useEffect(() => {
    const es = new EventSource(
      `/api/v1/projects/${project.id}/issues/stream`,
    );
    es.onmessage = (ev) => {
      let parsed: IssueStreamEvent;
      try {
        parsed = JSON.parse(ev.data) as IssueStreamEvent;
      } catch {
        return;
      }
      if (parsed.type === "issue.deleted") {
        setIssues((prev) => {
          const next = prev.filter((i) => i.id !== parsed.issueId);
          if (next.length !== prev.length) {
            setTotal((t) => Math.max(0, t - 1));
          }
          return next;
        });
        return;
      }
      if (parsed.type === "issue.created") {
        if (filterSet.size > 0 && !filterSet.has(parsed.issue.status)) return;
        setIssues((prev) => {
          if (prev.some((i) => i.id === parsed.issue.id)) return prev;
          setTotal((t) => t + 1);
          return [parsed.issue, ...prev];
        });
        return;
      }
      // issue.updated — if a filter is active and the issue's new status no
      // longer matches, remove it from the local list to mirror SQL results.
      if (filterSet.size > 0 && !filterSet.has(parsed.issue.status)) {
        setIssues((prev) => {
          const next = prev.filter((i) => i.id !== parsed.issue.id);
          if (next.length !== prev.length) {
            setTotal((t) => Math.max(0, t - 1));
          }
          return next;
        });
        return;
      }
      setIssues((prev) => {
        const exists = prev.some((i) => i.id === parsed.issue.id);
        if (!exists) {
          // Issue moved into the filtered set after a status change.
          setTotal((t) => t + 1);
          return [parsed.issue, ...prev];
        }
        return prev.map((i) =>
          i.id === parsed.issue.id ? { ...i, ...parsed.issue } : i,
        );
      });
    };
    return () => {
      es.close();
    };
  }, [project.id, filterSet]);

  return (
    <>
      <IssuesSection
        projectId={project.id}
        issues={issues}
        total={total}
        hasMore={hasMore}
        loadingMore={loadingMore}
        loadMoreError={loadMoreError}
        statusFilter={statusFilter}
        onStatusFilterChange={handleStatusFilterChange}
        refreshing={refreshing}
        onLoadMore={handleLoadMore}
        onIssueCreated={handleIssueCreated}
      />
      <IssueDrawer
        project={project}
        issues={issues}
        onIssueUpdate={handleIssueUpdate}
      />
    </>
  );
}
