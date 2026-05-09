"use client";

import { GitBranch, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ApiClientError, listIssuesRequest } from "@/lib/api-client";
import type { IssueDTO } from "@/lib/validations/issue-schema";

const ACTIVE_STATUSES = ["backlog", "todo", "in_progress", "in_review"] as const;

type Props = {
  projectId: string;
  projectKey: string;
};

/**
 * Header dropdown that lists every issue with an active worktree the user
 * can resume editing docs in. Lazy-loads the issue list the first time
 * the menu opens to keep the docs page render light.
 */
export function WorktreePicker({ projectId, projectKey }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [issues, setIssues] = useState<IssueDTO[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || issues !== null) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show spinner and clear stale error while the lazy fetch runs
    setLoading(true);
    setError(null);
    listIssuesRequest({
      projectId,
      pageSize: 50,
      status: [...ACTIVE_STATUSES],
    })
      .then((page) => {
        if (cancelled) return;
        setIssues(page.items);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to load worktrees",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, issues, projectId]);

  function handlePick(issueId: string) {
    setOpen(false);
    router.push(`/docs/${projectKey}?editIssueId=${issueId}`);
    router.refresh();
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Available worktrees"
          className="size-8 p-0"
        >
          <GitBranch className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>Available worktrees</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {loading ? (
          <div className="flex items-center justify-center px-2 py-3 text-xs text-muted-foreground">
            <Loader2 className="mr-2 size-3.5 animate-spin" />
            Loading…
          </div>
        ) : error ? (
          <p className="px-2 py-3 text-xs text-destructive">{error}</p>
        ) : !issues || issues.length === 0 ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">
            No active issues with worktrees yet.
          </p>
        ) : (
          issues.map((issue) => (
            <DropdownMenuItem
              key={issue.id}
              onSelect={() => handlePick(issue.id)}
              className="gap-2"
            >
              <GitBranch className="size-3.5" />
              <span className="font-mono text-[11px] text-muted-foreground">
                {issue.key}
              </span>
              <span className="truncate">{issue.title}</span>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
