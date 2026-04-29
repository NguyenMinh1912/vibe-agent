"use client";

import { useCallback, useEffect, useState } from "react";

import { ApiClientError } from "@/lib/api-client/fetch";
import { listIssuesRequest } from "@/lib/api-client/issues";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { IssueDrawer } from "./issue-drawer";
import { IssuesSection } from "./issues-section";

const PAGE_SIZE = 10;

type IssueStreamEvent =
  | { type: "issue.created"; issue: IssueDTO }
  | { type: "issue.updated"; issue: IssueDTO }
  | { type: "issue.deleted"; issueId: string };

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

  const hasMore = issues.length < total;

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const next = await listIssuesRequest({
        projectId: project.id,
        page: page + 1,
        pageSize: PAGE_SIZE,
      });
      setIssues((prev) => {
        const seen = new Set(prev.map((i) => i.id));
        return [...prev, ...next.filter((i) => !seen.has(i.id))];
      });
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

  const handleIssueCreated = useCallback((issue: IssueDTO) => {
    setIssues((prev) => {
      if (prev.some((i) => i.id === issue.id)) return prev;
      // Bump total alongside the insert so optimistic local creates and SSE
      // echoes don't double-count.
      setTotal((t) => t + 1);
      return [issue, ...prev];
    });
  }, []);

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
        setIssues((prev) => {
          if (prev.some((i) => i.id === parsed.issue.id)) return prev;
          setTotal((t) => t + 1);
          return [parsed.issue, ...prev];
        });
        return;
      }
      // issue.updated
      setIssues((prev) =>
        prev.map((i) =>
          i.id === parsed.issue.id ? { ...i, ...parsed.issue } : i,
        ),
      );
    };
    return () => {
      es.close();
    };
  }, [project.id]);

  return (
    <>
      <IssuesSection
        projectId={project.id}
        issues={issues}
        total={total}
        hasMore={hasMore}
        loadingMore={loadingMore}
        loadMoreError={loadMoreError}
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
