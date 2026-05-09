"use client";

import { GitPullRequest, Github, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { ApiClientError } from "@/lib/api-client/fetch";
import { listProjectPullRequestsRequest } from "@/lib/api-client/projects";
import { cn } from "@/lib/utils";
import type { ProjectDTO } from "@/lib/validations/project-schema";
import type {
  PullRequestDTO,
  PullRequestStateFilter,
} from "@/lib/validations/pull-request-schema";

import { PullRequestRow } from "./pull-request-row";

const STATE_TABS: ReadonlyArray<{
  value: PullRequestStateFilter;
  label: string;
}> = [
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];

export function ProjectPullRequestsPanel({
  project,
  initialItems,
  initialTotal,
  initialError,
  pageSize,
}: {
  project: ProjectDTO;
  initialItems: PullRequestDTO[];
  initialTotal: number;
  initialError: string | null;
  pageSize: number;
}) {
  const [items, setItems] = useState<PullRequestDTO[]>(initialItems);
  const [total, setTotal] = useState<number>(initialTotal);
  const [page, setPage] = useState(1);
  const [state, setStateValue] = useState<PullRequestStateFilter>("open");
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const fetchSeqRef = useRef(0);
  const initialFetchDoneRef = useRef(false);

  const hasMore = items.length < total;
  const githubConnected = project.github.connected;

  // Refetch from page 1 whenever the state filter changes. Skip the very
  // first render so we don't discard the SSR-supplied list.
  useEffect(() => {
    if (!initialFetchDoneRef.current) {
      initialFetchDoneRef.current = true;
      return;
    }
    if (!githubConnected) return;
    const seq = ++fetchSeqRef.current;
    listProjectPullRequestsRequest(project.id, {
      page: 1,
      pageSize,
      state,
    })
      .then((result) => {
        if (seq !== fetchSeqRef.current) return;
        setItems(result.items);
        setTotal(result.total);
        setPage(1);
        setError(null);
      })
      .catch((err) => {
        if (seq !== fetchSeqRef.current) return;
        setError(
          err instanceof ApiClientError || err instanceof Error
            ? err.message
            : "Failed to load pull requests",
        );
      });
  }, [state, githubConnected, project.id, pageSize]);

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const result = await listProjectPullRequestsRequest(project.id, {
        page: page + 1,
        pageSize,
        state,
      });
      setItems((prev) => mergeUnique(prev, result.items));
      setTotal(result.total);
      setPage((p) => p + 1);
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Failed to load pull requests",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  if (!githubConnected) {
    return <NotConnectedNotice projectId={project.id} />;
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">
          {total} {total === 1 ? "pull request" : "pull requests"}
        </h2>
        <div
          role="tablist"
          aria-label="Pull request state filter"
          className="inline-flex h-8 items-center rounded-md bg-muted/40 p-1"
        >
          {STATE_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={state === tab.value}
              onClick={() => setStateValue(tab.value)}
              className={cn(
                "inline-flex h-6 items-center rounded-sm px-2.5 text-xs font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                state === tab.value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      {items.length === 0 && !error ? (
        <div className="rounded-lg border border-dashed border-border/60 bg-muted/20 p-8 text-center text-sm text-muted-foreground">
          <GitPullRequest className="mx-auto mb-2 size-5" />
          No pull requests in this view.
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          {items.map((pr) => (
            <PullRequestRow
              key={pr.id}
              pr={pr}
              projectId={project.id}
              onMerged={(prId) =>
                setItems((prev) =>
                  prev.map((p) =>
                    p.id === prId ? { ...p, state: "merged", mergedAt: new Date().toISOString() } : p,
                  ),
                )
              }
            />
          ))}
        </div>
      )}

      {hasMore ? (
        <div className="flex justify-center pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleLoadMore}
            disabled={loadingMore}
          >
            {loadingMore ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Loading…
              </>
            ) : (
              `Load more (${total - items.length} remaining)`
            )}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function NotConnectedNotice({ projectId }: { projectId: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border/60 bg-muted/20 p-8 text-center">
      <Github className="mx-auto mb-3 size-6 text-muted-foreground" />
      <h2 className="text-sm font-semibold">GitHub is not connected</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Connect this project to a GitHub account to see its pull requests here.
      </p>
      <Button asChild size="sm" className="mt-4">
        <Link href={`/projects/${projectId}/settings`}>
          <Github className="size-4" />
          Connect in settings
        </Link>
      </Button>
    </div>
  );
}

function mergeUnique(
  prev: PullRequestDTO[],
  next: PullRequestDTO[],
): PullRequestDTO[] {
  const seen = new Set(prev.map((p) => p.id));
  return [...prev, ...next.filter((p) => !seen.has(p.id))];
}
