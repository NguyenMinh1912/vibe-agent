"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ProjectPreviewButton } from "@/components/features/projects/project-preview-button";
import { ApiClientError } from "@/lib/api-client/fetch";
import { listIssuesRequest } from "@/lib/api-client/issues";
import type { IssueDTO, IssueStatus } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";
import { subscribe } from "@/lib/ws/client";

import { STATUS_OPTIONS } from "./issue-display";
import { IssueDrawer } from "./issue-drawer";
import { IssuesSection } from "./issues-section";
import { ALL_VIEW_ID, type SelectedView } from "./issue-view-tabs";

const PAGE_SIZE = 10;
const STATUS_FILTER_STORAGE_KEY = "vibe-agent:issues-status-filter";
const VIEW_STORAGE_KEY = "vibe-agent:issues-selected-view";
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
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedViewId, setSelectedViewId] = useState<string>(ALL_VIEW_ID);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // The SSR-supplied `initialIssues` is always unfiltered (the server can't
  // read the localStorage-persisted view/filter). When a filter is restored
  // on mount, that list is stale and must not be shown — flip this false so a
  // loading state renders until the first filtered fetch lands. Starts true so
  // the no-filter case shows the SSR list immediately and hydration matches.
  const [filteredListReady, setFilteredListReady] = useState(true);
  // Bumped to force a refetch of the first page — used when an issue
  // create/update fires while a JQL query is active and we can't tell
  // client-side whether the new shape matches the server filter.
  const [refreshTick, setRefreshTick] = useState(0);
  const fetchSeqRef = useRef(0);
  // IDs of issues created via this panel's "New issue" action. Stream cards
  // read this on mount to start a freshly created issue on the Details tab
  // instead of the page-wide default (which may be Sessions). A stable
  // (lazily-created) Set is enough: adding the issue to `issues` triggers the
  // re-render that mounts the card, and the card body reads the set only in its
  // initial-state initializer. Held in state (not a ref) so it's safe to read
  // during render; mutating it in place intentionally doesn't re-render.
  const [newIssueIds] = useState<Set<string>>(() => new Set());
  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const hasMore = issues.length < total;
  const filterSet = useMemo(() => new Set(statusFilter), [statusFilter]);

  // Hydrate the persisted status filter and view selection (+ its JQL) on
  // mount. Runs in a layout effect so the state lands before the browser
  // paints the hydrated tree: if a filter is restored we swap to a loading
  // state instead of flashing the unfiltered SSR list. parseStatusFilter
  // returns the stable EMPTY_FILTER ref for "none stored", so applying it is
  // a no-op that won't trigger an extra refetch.
  useLayoutEffect(() => {
    if (typeof window === "undefined") return;

    let nextStatus: IssueStatus[] = EMPTY_FILTER;
    try {
      nextStatus = parseStatusFilter(
        window.localStorage.getItem(STATUS_FILTER_STORAGE_KEY),
      );
    } catch {
      // Ignore storage failures (private mode, quota, etc.).
    }

    let nextJql = "";
    try {
      const raw = window.localStorage.getItem(
        `${VIEW_STORAGE_KEY}:${project.id}`,
      );
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SelectedView> | null;
        if (parsed && typeof parsed.id === "string") {
          setSelectedViewId(parsed.id);
          if (typeof parsed.jql === "string") nextJql = parsed.jql;
        }
      }
    } catch {
      // Ignore storage / JSON failures.
    }

    if (nextStatus.length > 0) setStatusFilterState(nextStatus);
    if (nextJql.length > 0) setSearchQuery(nextJql);

    // A restored filter means the SSR list is stale; hide it behind a loading
    // state until the fetch the changes above trigger resolves.
    if (nextStatus.length > 0 || nextJql.length > 0) {
      setFilteredListReady(false);
    }
  }, [project.id]);

  const handleViewSelect = useCallback(
    (view: SelectedView) => {
      setSelectedViewId(view.id);
      setSearchQuery(view.jql);
      if (typeof window === "undefined") return;
      try {
        window.localStorage.setItem(
          `${VIEW_STORAGE_KEY}:${project.id}`,
          JSON.stringify(view),
        );
      } catch {
        // Ignore storage failures.
      }
    },
    [project.id],
  );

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

  // Refetch the first page from the server whenever the SQL filter or
  // search query changes. Skips the very first render so we don't discard
  // the SSR-supplied list.
  const initialFetchDoneRef = useRef(false);
  useEffect(() => {
    if (!initialFetchDoneRef.current) {
      initialFetchDoneRef.current = true;
      // If the hydrated filter is non-empty or there's an active search,
      // fall through to refetch with it.
      if (statusFilter.length === 0 && searchQuery.length === 0) return;
    }
    const seq = ++fetchSeqRef.current;
    setRefreshing(true);
    setLoadMoreError(null);
    listIssuesRequest({
      projectId: project.id,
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
        // Bad-request from the server most likely came from an invalid
        // search query — surface it next to the search input rather than
        // the load-more button.
        if (err instanceof ApiClientError && err.code === "BAD_REQUEST") {
          setSearchError(message);
        } else {
          setLoadMoreError(message);
        }
      })
      .finally(() => {
        if (seq !== fetchSeqRef.current) return;
        setRefreshing(false);
        // The list now reflects the active filter — safe to reveal it (and to
        // drop the initial loading state restored on mount).
        setFilteredListReady(true);
      });
  }, [project.id, statusFilter, searchQuery, refreshTick]);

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

  const searchActive = searchQuery.length > 0;

  const handleIssueCreated = useCallback(
    (issue: IssueDTO) => {
      // Mark as just-created so its stream card opens on Details, not the
      // page-wide default tab.
      newIssueIds.add(issue.id);
      // Respect the SQL filter — a freshly created issue may not match.
      if (filterSet.size > 0 && !filterSet.has(issue.status)) return;
      // With an active JQL query we can't tell client-side whether the
      // new issue matches; refetch so the server applies the filter.
      if (searchActive) {
        triggerRefresh();
        return;
      }
      setIssues((prev) => {
        if (prev.some((i) => i.id === issue.id)) return prev;
        setTotal((t) => t + 1);
        return [issue, ...prev];
      });
    },
    [filterSet, searchActive, triggerRefresh, newIssueIds],
  );

  const handleIssueUpdate = useCallback((updated: IssueDTO) => {
    setIssues((prev) =>
      prev.map((i) => (i.id === updated.id ? { ...i, ...updated } : i)),
    );
  }, []);

  // Subscribe to server-pushed issue events so the list stays live across
  // tabs and across other entry points (PR creation, deletes, status edits).
  useEffect(() => {
    return subscribe(
      "project-issues",
      { projectId: project.id },
      (payload) => {
        const parsed = payload as IssueStreamEvent;
        // The project-issues stream carries every issue mutation, including
        // kind="conversation" rows that belong to the chat tab. Drop those
        // here so the kanban/list views stay focused on regular work items.
        if (parsed.type !== "issue.deleted" && parsed.issue.kind !== "issue") {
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
          if (filterSet.size > 0 && !filterSet.has(parsed.issue.status))
            return;
          // With an active JQL query, we can't evaluate it client-side —
          // refetch the first page so the server applies the filter.
          if (searchActive) {
            triggerRefresh();
            return;
          }
          setIssues((prev) => {
            if (prev.some((i) => i.id === parsed.issue.id)) return prev;
            setTotal((t) => t + 1);
            return [parsed.issue, ...prev];
          });
          return;
        }
        // issue.updated — if a filter is active and the issue's new status
        // no longer matches, remove it from the local list to mirror SQL.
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
            // With JQL active we can't tell whether the new shape matches,
            // so refetch and let the server reconcile.
            if (searchActive) {
              triggerRefresh();
              return prev;
            }
            setTotal((t) => t + 1);
            return [parsed.issue, ...prev];
          }
          return prev.map((i) =>
            i.id === parsed.issue.id ? { ...i, ...parsed.issue } : i,
          );
        });
      },
    );
  }, [project.id, filterSet, searchActive, triggerRefresh]);

  return (
    <IssueDrawer
      project={project}
      issues={issues}
      onIssueUpdate={handleIssueUpdate}
    >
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
        initialLoading={!filteredListReady}
        onLoadMore={handleLoadMore}
        onIssueCreated={handleIssueCreated}
        onIssueUpdate={handleIssueUpdate}
        newIssueIds={newIssueIds}
        selectedViewId={selectedViewId}
        onViewSelect={handleViewSelect}
        headerExtras={<ProjectPreviewButton project={project} />}
      />
    </IssueDrawer>
  );
}
