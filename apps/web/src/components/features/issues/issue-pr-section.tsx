"use client";

import { ExternalLink, GitBranch, GitPullRequest } from "lucide-react";
import { useEffect, useState } from "react";

import { PullRequestStateBadge } from "@/components/features/pull-requests/pull-request-state-badge";
import { getIssuePullRequestRequest } from "@/lib/api-client";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { PullRequestDTO } from "@/lib/validations/pull-request-schema";

type Props = {
  issue: IssueDTO;
};

export function IssuePrSection({ issue }: Props) {
  const [pr, setPr] = useState<PullRequestDTO | null>(null);

  useEffect(() => {
    if (!issue.prUrl) return;
    getIssuePullRequestRequest(issue.id)
      .then((data) => setPr(data))
      .catch(() => undefined);
  }, [issue.id, issue.prUrl]);

  if (!issue.prUrl) return null;

  return (
    <div className="space-y-2">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">
        Pull Request
      </p>
      <a
        href={issue.prUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-3 rounded-md border border-border/60 px-3 py-2.5 text-sm transition-colors hover:bg-accent/40"
      >
        {pr ? (
          <PullRequestStateBadge state={pr.state} />
        ) : (
          <GitPullRequest className="size-4 shrink-0 text-muted-foreground" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">
              {pr ? pr.title : issue.title}
            </span>
            {pr && (
              <span className="shrink-0 text-xs text-muted-foreground">
                #{pr.number}
              </span>
            )}
          </div>
          {pr && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
              <GitBranch className="size-3" />
              <span className="font-mono">{pr.headBranch}</span>
              <span>→</span>
              <span className="font-mono">{pr.baseBranch}</span>
            </p>
          )}
        </div>
        <ExternalLink className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      </a>
    </div>
  );
}
