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
      <div className="flex h-full items-center justify-center gap-2 text-xs text-[#969696]">
        <Loader2 className="size-3 animate-spin" />
        Loading diff…
      </div>
    );
  }
  if (error) {
    return <div className="px-4 py-3 text-sm text-[#f48771]">{error}</div>;
  }
  if (!diff) return null;

  const isBinary = diff.isBinary || parsed.isBinary;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#1e1e1e] text-[#cccccc]">
      <div className="flex shrink-0 items-center gap-2 border-b border-[#2d2d30] bg-[#252526] px-3 py-2 text-[12px]">
        <span className="rounded-sm bg-[#3c3c3c] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#cccccc]">
          {selection.source === "staged" ? "Staged" : "Working tree"}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono">
          {diff.oldPath && diff.oldPath !== diff.path ? (
            <span className="text-[#969696]">
              {diff.oldPath}
              <span className="px-1">→</span>
            </span>
          ) : null}
          {diff.path}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto font-mono text-[12px] leading-5">
        {isBinary ? (
          <div className="px-3 py-3 text-xs italic text-[#969696]">
            Binary file not shown.
          </div>
        ) : parsed.hunks.length === 0 ? (
          <div className="px-3 py-3 text-xs italic text-[#969696]">
            No textual changes.
          </div>
        ) : (
          parsed.hunks.map((hunk, i) => (
            <div key={`${hunk.header}-${i}`}>
              <div className="bg-[#2a2d2e] px-2 py-1 text-[11px] text-[#75beff]">
                {hunk.header}
              </div>
              {hunk.lines.map((line, j) => (
                <div
                  key={j}
                  className={cn(
                    "flex whitespace-pre",
                    line.kind === "added" && "bg-[#1c3026]",
                    line.kind === "removed" && "bg-[#3a1d1d]",
                  )}
                >
                  <span className="w-10 shrink-0 select-none px-1 text-right text-[#6c6c6c]">
                    {line.oldNumber ?? ""}
                  </span>
                  <span className="w-10 shrink-0 select-none px-1 text-right text-[#6c6c6c]">
                    {line.newNumber ?? ""}
                  </span>
                  <span
                    className={cn(
                      "w-4 shrink-0 select-none text-center",
                      line.kind === "added" && "text-[#73c991]",
                      line.kind === "removed" && "text-[#f48771]",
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
