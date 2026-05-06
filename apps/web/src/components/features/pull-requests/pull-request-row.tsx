import { ExternalLink, GitBranch } from "lucide-react";
import Image from "next/image";

import { formatDate } from "@/lib/date-format";
import type { PullRequestDTO } from "@/lib/validations/pull-request-schema";

import { PullRequestStateBadge } from "./pull-request-state-badge";

export function PullRequestRow({ pr }: { pr: PullRequestDTO }) {
  return (
    <a
      href={pr.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex items-center gap-3 border-b border-border/60 px-3 py-3 transition-colors hover:bg-accent/40"
    >
      <PullRequestStateBadge state={pr.state} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">{pr.title}</span>
          <span className="shrink-0 text-xs text-muted-foreground">
            #{pr.number}
          </span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {pr.authorLogin ? (
            <span className="inline-flex items-center gap-1.5">
              {pr.authorAvatarUrl ? (
                <Image
                  src={pr.authorAvatarUrl}
                  alt=""
                  width={16}
                  height={16}
                  className="rounded-full"
                  unoptimized
                />
              ) : null}
              <span>@{pr.authorLogin}</span>
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1">
            <GitBranch className="size-3" />
            <span className="font-mono">{pr.headBranch}</span>
            <span>→</span>
            <span className="font-mono">{pr.baseBranch}</span>
          </span>
          <span>updated {formatDate(pr.updatedAt)}</span>
        </div>
      </div>
      <ExternalLink className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
    </a>
  );
}
