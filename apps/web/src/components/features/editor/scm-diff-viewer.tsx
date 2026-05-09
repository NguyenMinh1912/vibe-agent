"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { parsePatch } from "@/components/features/issues/git-diff/parse-patch";
import { ApiClientError, getScmFileDiffRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { ScmFileDiffDTO } from "@/lib/validations/scm-schema";

import type { ScmFileSelection } from "./scm-panel";

type Props = {
  issueId: string;
  selection: ScmFileSelection;
};

export function ScmDiffViewer({ issueId, selection }: Props) {
  // Component is remounted (via `key`) by the parent whenever `selection`
  // changes, so we fetch exactly once on mount and only set state in
  // async callbacks — the initial render already shows the loading state.
  const [diff, setDiff] = useState<ScmFileDiffDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getScmFileDiffRequest(issueId, selection.path, selection.source)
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
  }, [issueId, selection.path, selection.source]);

  const parsed = useMemo(() => parsePatch(diff?.patch ?? ""), [diff?.patch]);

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

  const isBinary = diff.isBinary || parsed.isBinary;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-surface px-3 py-2 text-[12px]">
        <span className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
          {selection.source === "staged" ? "Staged" : "Working tree"}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono">
          {diff.oldPath && diff.oldPath !== diff.path ? (
            <span className="text-muted-foreground">
              {diff.oldPath}
              <span className="px-1">→</span>
            </span>
          ) : null}
          {diff.path}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto font-mono text-[12px] leading-5">
        {isBinary ? (
          <div className="px-3 py-3 text-xs italic text-muted-foreground">
            Binary file not shown.
          </div>
        ) : parsed.hunks.length === 0 ? (
          <div className="px-3 py-3 text-xs italic text-muted-foreground">
            No textual changes.
          </div>
        ) : (
          parsed.hunks.map((hunk, i) => (
            <div key={`${hunk.header}-${i}`}>
              <div className="bg-muted px-2 py-1 text-[11px] text-info">
                {hunk.header}
              </div>
              {hunk.lines.map((line, j) => (
                <div
                  key={j}
                  className={cn(
                    "flex whitespace-pre",
                    line.kind === "added" && "bg-editor-diff-added",
                    line.kind === "removed" && "bg-editor-diff-removed",
                  )}
                >
                  <span className="w-10 shrink-0 select-none px-1 text-right text-muted-foreground">
                    {line.oldNumber ?? ""}
                  </span>
                  <span className="w-10 shrink-0 select-none px-1 text-right text-muted-foreground">
                    {line.newNumber ?? ""}
                  </span>
                  <span
                    className={cn(
                      "w-4 shrink-0 select-none text-center",
                      line.kind === "added" && "text-success",
                      line.kind === "removed" && "text-destructive",
                    )}
                  >
                    {line.kind === "added"
                      ? "+"
                      : line.kind === "removed"
                        ? "−"
                        : " "}
                  </span>
                  <span className="min-w-0 flex-1 break-all px-1">
                    {line.text || " "}
                  </span>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
