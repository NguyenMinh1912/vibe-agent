"use client";

import { GitCommitHorizontal, Loader2, RotateCcw } from "lucide-react";
import { memo } from "react";

import { Button } from "@/components/ui/button";
import type { IssueCommitDTO } from "@/lib/validations/issue-schema";

type Props = {
  commits: IssueCommitDTO[];
  selectedShas: string[];
  loading: boolean;
  error: string | null;
  onToggle: (sha: string) => void;
  onClearAll: () => void;
  onRetry: () => void;
};

export const CommitList = memo(function CommitList({
  commits,
  selectedShas,
  loading,
  error,
  onToggle,
  onClearAll,
  onRetry,
}: Props) {
  const selectedSet = new Set(selectedShas);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between px-2 py-1.5">
        <span className="text-xs font-medium text-foreground">
          Commits
          {commits.length > 0 ? (
            <span className="ml-1.5 rounded bg-muted px-1 text-[10px] tabular-nums text-muted-foreground">
              {commits.length}
            </span>
          ) : null}
        </span>
        <div className="flex items-center gap-1">
          {loading ? (
            <Loader2 className="size-3 animate-spin text-muted-foreground" />
          ) : null}
          {selectedShas.length > 0 ? (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[10px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {/* Error state */}
      {error ? (
        <div className="mx-2 mb-1 flex items-center gap-1.5 rounded border border-destructive/30 bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
          <span className="flex-1 truncate">{error}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-5 shrink-0"
            onClick={onRetry}
          >
            <RotateCcw className="size-3" />
          </Button>
        </div>
      ) : null}

      {/* Commit list */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading && commits.length === 0 ? (
          // Skeleton
          <div className="space-y-px px-1">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-[52px] animate-pulse rounded bg-muted/50"
              />
            ))}
          </div>
        ) : commits.length === 0 ? (
          <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
            No commits yet
          </div>
        ) : (
          <div className="space-y-px px-1 py-0.5">
            {commits.map((commit) => {
              const isSelected = selectedSet.has(commit.sha);
              return (
                <CommitListItem
                  key={commit.sha}
                  commit={commit}
                  isSelected={isSelected}
                  onToggle={onToggle}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Selection summary */}
      {selectedShas.length > 0 ? (
        <div className="shrink-0 border-t border-border/60 px-2 py-1 text-[10px] text-muted-foreground">
          {selectedShas.length} commit{selectedShas.length === 1 ? "" : "s"} selected
        </div>
      ) : (
        <div className="shrink-0 border-t border-border/60 px-2 py-1 text-[10px] text-muted-foreground">
          All branch changes
        </div>
      )}
    </div>
  );
});

// ---------------------------------------------------------------------------
// Single commit row
// ---------------------------------------------------------------------------

type ItemProps = {
  commit: IssueCommitDTO;
  isSelected: boolean;
  onToggle: (sha: string) => void;
};

const CommitListItem = memo(function CommitListItem({
  commit,
  isSelected,
  onToggle,
}: ItemProps) {
  const relTime = formatRelativeTime(commit.timestamp);

  return (
    <button
      type="button"
      onClick={() => onToggle(commit.sha)}
      title={commit.message}
      className={[
        "group flex w-full items-start gap-2 rounded px-2 py-1.5 text-left transition-colors",
        isSelected
          ? "border-l-2 border-primary bg-accent pl-1.5"
          : "border-l-2 border-transparent hover:bg-muted/60",
      ].join(" ")}
    >
      {/* Checkbox indicator */}
      <span
        aria-hidden
        className={[
          "mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded border text-[9px]",
          isSelected
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border bg-background",
        ].join(" ")}
      >
        {isSelected ? "✓" : ""}
      </span>

      {/* Commit info */}
      <span className="min-w-0 flex-1">
        {/* SHA + message row */}
        <span className="flex items-baseline gap-1.5">
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
            {commit.shortSha}
          </span>
          <span className="truncate text-[11px] font-medium text-foreground">
            {commit.message}
          </span>
        </span>
        {/* Author + time row */}
        <span className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
          <GitCommitHorizontal className="size-2.5 shrink-0" />
          <span className="truncate">{commit.author}</span>
          <span className="shrink-0">·</span>
          <span className="shrink-0">{relTime}</span>
        </span>
      </span>
    </button>
  );
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatRelativeTime(iso: string): string {
  try {
    const ms = Date.now() - new Date(iso).getTime();
    const secs = Math.floor(ms / 1000);
    if (secs < 60) return "just now";
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo`;
    return `${Math.floor(months / 12)}y`;
  } catch {
    return "";
  }
}
