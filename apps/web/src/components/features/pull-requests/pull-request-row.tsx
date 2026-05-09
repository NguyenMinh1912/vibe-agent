"use client";

import { ExternalLink, GitBranch, GitMerge, Loader2 } from "lucide-react";
import Image from "next/image";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDate } from "@/lib/date-format";
import { ApiClientError } from "@/lib/api-client/fetch";
import { mergePullRequestRequest } from "@/lib/api-client/projects";
import type { MergePullRequestInput } from "@/lib/validations/pull-request-schema";
import type { PullRequestDTO } from "@/lib/validations/pull-request-schema";

import { PullRequestStateBadge } from "./pull-request-state-badge";

const MERGE_METHODS: Array<{ value: MergePullRequestInput["mergeMethod"]; label: string }> = [
  { value: "merge", label: "Create a merge commit" },
  { value: "squash", label: "Squash and merge" },
  { value: "rebase", label: "Rebase and merge" },
];

export function PullRequestRow({
  pr,
  projectId,
  onMerged,
}: {
  pr: PullRequestDTO;
  projectId: string;
  onMerged?: (prId: number) => void;
}) {
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isMergeable = pr.state === "open" || pr.state === "draft";

  async function handleMerge(method: MergePullRequestInput["mergeMethod"]) {
    setMerging(true);
    setError(null);
    try {
      await mergePullRequestRequest(projectId, pr.number, { mergeMethod: method });
      onMerged?.(pr.id);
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
    <div className="flex flex-col border-b border-border/60 last:border-b-0">
      <div className="group flex items-center gap-3 px-3 py-3 transition-colors hover:bg-accent/40">
        <PullRequestStateBadge state={pr.state} />
        <a
          href={pr.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-w-0 flex-1 items-center gap-2"
        >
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
        {isMergeable ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                disabled={merging}
                className="shrink-0"
                onClick={(e) => e.stopPropagation()}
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
  );
}
