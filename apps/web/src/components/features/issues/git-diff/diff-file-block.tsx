"use client";

import { forwardRef, memo, useMemo } from "react";

import { cn } from "@/lib/utils";
import type { IssueDiffFileDTO } from "@/lib/validations/issue-schema";

import { parsePatch, type DiffLine } from "./parse-patch";

type Props = {
  file: IssueDiffFileDTO;
};

function DiffFileBlockImpl({ file }: Props, ref: React.Ref<HTMLDivElement>) {
  const parsed = useMemo(() => parsePatch(file.patch), [file.patch]);

  return (
    <div
      ref={ref}
      data-file-path={file.path}
      className="overflow-hidden rounded-md border border-border/60 bg-background"
    >
      <div className="flex items-center gap-3 border-b border-border/60 bg-muted/30 px-3 py-2 text-xs">
        <StatusBadge status={file.status} />
        <div className="min-w-0 flex-1 truncate font-mono text-[12px]">
          {file.oldPath && file.oldPath !== file.path ? (
            <span className="text-muted-foreground">
              {file.oldPath}
              <span className="px-1">→</span>
            </span>
          ) : null}
          <span>{file.path}</span>
        </div>
        <DiffStats
          additions={file.additions}
          deletions={file.deletions}
          isBinary={file.isBinary || parsed.isBinary}
        />
      </div>
      <div className="font-mono text-[11px] leading-5">
        {parsed.isBinary || file.isBinary ? (
          <div className="px-3 py-3 text-xs italic text-muted-foreground">
            Binary file not shown
          </div>
        ) : parsed.hunks.length === 0 ? (
          <div className="px-3 py-3 text-xs italic text-muted-foreground">
            No textual changes
          </div>
        ) : (
          parsed.hunks.map((hunk, i) => (
            <div key={`${hunk.header}-${i}`}>
              <div className="bg-[color:var(--accent)]/40 px-2 py-1 text-[10px] text-muted-foreground">
                {hunk.header}
              </div>
              {hunk.lines.map((line, j) => (
                <DiffLineRow key={j} line={line} />
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export const DiffFileBlock = memo(
  forwardRef<HTMLDivElement, Props>(DiffFileBlockImpl),
  (prev, next) =>
    prev.file.path === next.file.path &&
    prev.file.patch === next.file.patch &&
    prev.file.status === next.file.status &&
    prev.file.additions === next.file.additions &&
    prev.file.deletions === next.file.deletions,
);
DiffFileBlock.displayName = "DiffFileBlock";

function DiffLineRow({ line }: { line: DiffLine }) {
  return (
    <div
      className={cn(
        "flex whitespace-pre-wrap",
        line.kind === "added" && "bg-[color:var(--success)]/10",
        line.kind === "removed" && "bg-destructive/10",
      )}
    >
      <span className="w-7 shrink-0 select-none px-1 text-right text-muted-foreground/60 sm:w-10">
        {line.oldNumber ?? ""}
      </span>
      <span className="w-7 shrink-0 select-none px-1 text-right text-muted-foreground/60 sm:w-10">
        {line.newNumber ?? ""}
      </span>
      <span
        className={cn(
          "w-4 shrink-0 select-none text-center",
          line.kind === "added" && "text-[color:var(--success)]",
          line.kind === "removed" && "text-destructive",
        )}
      >
        {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}
      </span>
      <span className="min-w-0 flex-1 break-all px-1 text-foreground/90">
        {line.text || " "}
      </span>
    </div>
  );
}

function DiffStats({
  additions,
  deletions,
  isBinary,
}: {
  additions: number;
  deletions: number;
  isBinary: boolean;
}) {
  if (isBinary) {
    return <span className="text-[11px] text-muted-foreground">binary</span>;
  }
  return (
    <span className="flex shrink-0 gap-2 font-mono text-[11px]">
      <span className="text-[color:var(--success)]">+{additions}</span>
      <span className="text-destructive">−{deletions}</span>
    </span>
  );
}

const STATUS_LABEL: Record<IssueDiffFileDTO["status"], string> = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
  copied: "C",
  "type-changed": "T",
};

const STATUS_COLOR: Record<IssueDiffFileDTO["status"], string> = {
  added: "bg-[color:var(--success)]/15 text-[color:var(--success)]",
  modified: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  deleted: "bg-destructive/15 text-destructive",
  renamed: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
  copied: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
  "type-changed": "bg-purple-500/15 text-purple-600 dark:text-purple-400",
};

function StatusBadge({ status }: { status: IssueDiffFileDTO["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded font-mono text-[10px] font-semibold",
        STATUS_COLOR[status],
      )}
      title={status}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}
