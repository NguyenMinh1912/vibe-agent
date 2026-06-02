"use client";

import { GitCommitHorizontal, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { DiffFileBlock } from "@/components/features/issues/git-diff/diff-file-block";
import { ApiClientError, getIssueDiffRequest } from "@/lib/api-client";
import type { IssueDiffDTO } from "@/lib/validations/issue-schema";

import type { CommitSelection } from "./scm-panel";

type Props = {
  issueId: string;
  commit: CommitSelection;
};

export function CommitDiffViewer({ issueId, commit }: Props) {
  // Parent remounts this via `key={sha}` whenever the selected commit changes,
  // so we fetch exactly once on mount and only set state in async callbacks.
  const [diff, setDiff] = useState<IssueDiffDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getIssueDiffRequest(issueId, [commit.sha])
      .then((res) => {
        if (cancelled) return;
        setDiff(res);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError ? err.message : "Failed to load diff",
        );
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [issueId, commit.sha]);

  const totals = useMemo(() => {
    const files = diff?.files ?? [];
    return files.reduce(
      (acc, f) => {
        acc.additions += f.additions;
        acc.deletions += f.deletions;
        return acc;
      },
      { additions: 0, deletions: 0 },
    );
  }, [diff]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        Loading diff…
      </div>
    );
  }
  if (error) {
    return <div className="px-4 py-3 text-sm text-destructive">{error}</div>;
  }
  if (!diff) return null;

  const fileCount = diff.files.length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="shrink-0 border-b border-border bg-surface px-4 py-3">
        <div className="flex items-center gap-2 text-[12px]">
          <GitCommitHorizontal className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="font-mono text-[11px] text-muted-foreground">
            {commit.shortSha}
          </span>
          <span className="min-w-0 flex-1 truncate font-medium">
            {commit.message}
          </span>
        </div>
        <div className="mt-1.5 flex items-center gap-3 pl-5 font-mono text-[11px] text-muted-foreground">
          <span>
            {fileCount} file{fileCount === 1 ? "" : "s"} changed
          </span>
          <span className="text-[color:var(--success)]">+{totals.additions}</span>
          <span className="text-destructive">−{totals.deletions}</span>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {fileCount === 0 ? (
          <div className="px-1 py-3 text-xs italic text-muted-foreground">
            No changes in this commit.
          </div>
        ) : (
          <div className="space-y-3">
            {diff.files.map((file) => (
              <DiffFileBlock key={file.path} file={file} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
