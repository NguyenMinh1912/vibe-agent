"use client";

import { ExternalLink, GitBranch, GitMerge, GitPullRequest, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { PullRequestStateBadge } from "@/components/features/pull-requests/pull-request-state-badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ApiClientError } from "@/lib/api-client/fetch";
import { getIssuePullRequestRequest } from "@/lib/api-client";
import { mergePullRequestRequest } from "@/lib/api-client/projects";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { MergePullRequestInput, PullRequestDTO } from "@/lib/validations/pull-request-schema";

const MERGE_METHODS: Array<{ value: MergePullRequestInput["mergeMethod"]; label: string }> = [
  { value: "merge", label: "Create a merge commit" },
  { value: "squash", label: "Squash and merge" },
  { value: "rebase", label: "Rebase and merge" },
];

type Props = {
  issue: IssueDTO;
};

export function IssuePrSection({ issue }: Props) {
  const [pr, setPr] = useState<PullRequestDTO | null>(null);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!issue.prUrl) return;
    getIssuePullRequestRequest(issue.id)
      .then((data) => setPr(data))
      .catch(() => undefined);
  }, [issue.id, issue.prUrl]);

  if (!issue.prUrl) return null;

  const isMergeable = pr?.state === "open";

  async function handleMerge(method: MergePullRequestInput["mergeMethod"]) {
    if (!pr) return;
    setMerging(true);
    setError(null);
    try {
      await mergePullRequestRequest(issue.projectId, pr.number, { mergeMethod: method });
      const updated = await getIssuePullRequestRequest(issue.id);
      setPr(updated);
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Failed to merge pull request",
      );
    } finally {
      setMerging(false);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">
        Pull Request
      </p>
      <div className="flex flex-col rounded-md border border-border/60">
        <div className="group flex items-center gap-3 px-3 py-2.5">
          {pr ? (
            <PullRequestStateBadge state={pr.state} />
          ) : (
            <GitPullRequest className="size-4 shrink-0 text-muted-foreground" />
          )}
          <a
            href={issue.prUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 flex-1 text-sm transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="truncate font-medium">
                {pr ? pr.title : issue.title}
              </span>
              {pr && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  #{pr.number}
                </span>
              )}
              <ExternalLink className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            {pr && (
              <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                <GitBranch className="size-3" />
                <span className="font-mono">{pr.headBranch}</span>
                <span>→</span>
                <span className="font-mono">{pr.baseBranch}</span>
              </p>
            )}
          </a>
          {isMergeable ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={merging}
                  className="shrink-0"
                >
                  {merging ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <GitMerge className="size-3.5" />
                  )}
                  Merge
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {MERGE_METHODS.map((m) => (
                  <DropdownMenuItem
                    key={m.value}
                    onSelect={() => handleMerge(m.value)}
                  >
                    {m.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
        {error ? (
          <div className="px-3 pb-2 text-xs text-destructive">{error}</div>
        ) : null}
      </div>
    </div>
  );
}
