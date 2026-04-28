"use client";

import { Inbox as InboxIcon, Plus, RefreshCw } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { CreateIssueDrawer } from "@/components/features/issues/create-issue-drawer";
import {
  ApiClientError,
  listInboxIssuesRequest,
} from "@/lib/api-client";
import type { CommentDTO } from "@/lib/validations/comment-schema";
import type {
  InboxIssueDTO,
  IssueDTO,
} from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";
import { cn } from "@/lib/utils";

import { InboxItem } from "./inbox-item";
import { InboxThread } from "./inbox-thread";

type Props = {
  initialIssues: InboxIssueDTO[];
  projects: ProjectDTO[];
};

function sortByActivity(items: InboxIssueDTO[]): InboxIssueDTO[] {
  return [...items].sort(
    (a, b) =>
      new Date(b.lastActivityAt).getTime() -
      new Date(a.lastActivityAt).getTime(),
  );
}

export function InboxView({ initialIssues, projects }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [issues, setIssues] = useState<InboxIssueDTO[]>(() =>
    sortByActivity(initialIssues),
  );
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // When localStorage hasn't recorded a previous project pick yet, fall
  // back to the project of the most recent issue in the inbox.
  const fallbackProjectId = issues[0]?.projectId ?? null;

  const queryIssueId = searchParams.get("issue");
  const selectedId = useMemo(() => {
    if (queryIssueId && issues.some((i) => i.id === queryIssueId)) {
      return queryIssueId;
    }
    return issues[0]?.id ?? null;
  }, [issues, queryIssueId]);

  const selected = useMemo(
    () => issues.find((i) => i.id === selectedId) ?? null,
    [issues, selectedId],
  );

  const handleSelect = useCallback(
    (id: string) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("issue", id);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const next = await listInboxIssuesRequest({ limit: 50 });
      setIssues(sortByActivity(next));
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to refresh inbox",
      );
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Refresh the list when the user returns to the tab so cross-issue
  // activity (comments on issues other than the open one) shows up.
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") void refresh();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  // When the action bar updates an issue field (status/priority/etc.),
  // patch the matching item so the sidebar reflects it without a refetch.
  const handleIssueUpdate = useCallback((updated: IssueDTO) => {
    setIssues((prev) =>
      prev.map((i) => (i.id === updated.id ? { ...i, ...updated } : i)),
    );
  }, []);

  // When the create dialog produces a new issue, prepend it to the local
  // list so it shows up immediately without waiting for a server refetch.
  const handleCreated = useCallback(
    (issue: IssueDTO) => {
      const projectName =
        projects.find((p) => p.id === issue.projectId)?.name ?? "";
      const newItem: InboxIssueDTO = {
        ...issue,
        projectName,
        lastActivityAt: issue.updatedAt,
        lastCommentAt: null,
        lastCommentPreview: null,
        lastCommentAuthor: null,
        lastCommentActorType: null,
        commentCount: 0,
      };
      setIssues((prev) => [
        newItem,
        ...prev.filter((i) => i.id !== issue.id),
      ]);
    },
    [projects],
  );

  // When the open thread receives a new comment, bump that issue to the
  // top of the list locally without waiting for a full refetch.
  const handleActivity = useCallback(
    (issueId: string, at: string, latest: CommentDTO) => {
      setIssues((prev) => {
        const idx = prev.findIndex((i) => i.id === issueId);
        if (idx === -1) return prev;
        const current = prev[idx];
        if (!current) return prev;
        const currentAt = new Date(current.lastActivityAt).getTime();
        const nextAt = new Date(at).getTime();
        if (nextAt <= currentAt) return prev;
        const updated: InboxIssueDTO = {
          ...current,
          lastActivityAt: at,
          lastCommentAt: at,
          lastCommentPreview: latest.content,
          lastCommentAuthor: latest.author.name,
          lastCommentActorType: latest.actorType,
          commentCount: current.commentCount + 1,
        };
        const without = prev.filter((i) => i.id !== issueId);
        return [updated, ...without];
      });
    },
    [],
  );

  return (
    <div className="flex h-[calc(100vh-3rem)] min-h-0 flex-col">
      <header className="flex items-center justify-between border-b border-border/60 px-6 py-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Inbox</h1>
          <p className="text-xs text-muted-foreground">
            Active issues, sorted by latest activity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void refresh()}
            disabled={refreshing}
            className="gap-1"
          >
            <RefreshCw
              className={cn("size-3.5", refreshing && "animate-spin")}
            />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setCreateOpen(true)}
            disabled={projects.length === 0}
            className="gap-1"
          >
            <Plus className="size-3.5" />
            New issue
          </Button>
        </div>
      </header>

      <CreateIssueDrawer
        open={createOpen}
        onOpenChange={setCreateOpen}
        projects={projects}
        defaultProjectId={fallbackProjectId}
        onCreated={handleCreated}
      />

      {error ? (
        <p className="border-b border-destructive/40 bg-destructive/10 px-6 py-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-80 shrink-0 flex-col border-r border-border/60">
          {issues.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
              <InboxIcon className="size-8 text-muted-foreground/60" />
              <p className="text-sm font-medium">Inbox is empty</p>
              <p className="text-xs text-muted-foreground">
                Active issues will appear here as they get updates.
              </p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto">
              {issues.map((issue) => (
                <InboxItem
                  key={issue.id}
                  issue={issue}
                  active={issue.id === selectedId}
                  onSelect={handleSelect}
                />
              ))}
            </div>
          )}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {selected ? (
            <InboxThread
              key={selected.id}
              issue={selected}
              onActivity={handleActivity}
              onIssueUpdate={handleIssueUpdate}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <InboxIcon className="size-10 text-muted-foreground/60" />
              <p className="text-sm font-medium">Select a conversation</p>
              <p className="text-xs text-muted-foreground">
                Pick an issue on the left to start chatting.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
