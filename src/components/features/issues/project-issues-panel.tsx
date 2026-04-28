"use client";

import { useState } from "react";

import { ApiClientError } from "@/lib/api-client/fetch";
import { listIssuesRequest } from "@/lib/api-client/issues";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { IssueDrawer } from "./issue-drawer";
import { IssuesSection } from "./issues-section";

const PAGE_SIZE = 10;

export function ProjectIssuesPanel({
  project,
  initialIssues,
  total,
}: {
  project: ProjectDTO;
  initialIssues: IssueDTO[];
  total: number;
}) {
  const [issues, setIssues] = useState<IssueDTO[]>(initialIssues);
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
      />
      <IssueDrawer project={project} issues={issues} />
    </>
  );
}
