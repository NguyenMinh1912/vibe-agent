"use client";

// Minimal inline diff for Edit / MultiEdit tool inputs. Splits old/new strings
// into lines and renders red removals followed by green additions, vibe-kanban
// style. We intentionally do not try to be a full LCS-based unified diff —
// the input strings are typically small and a side-by-side block reads cleanly.

import { cn } from "@/lib/utils";

type Props = {
  oldString: string;
  newString: string;
};

function splitLines(s: string): string[] {
  if (s === "") return [];
  return s.split("\n");
}

export function InlineDiff({ oldString, newString }: Props) {
  const removed = splitLines(oldString);
  const added = splitLines(newString);

  if (removed.length === 0 && added.length === 0) {
    return (
      <div className="px-3 py-2 text-xs text-muted-foreground">
        (empty edit)
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-md border border-border/60 bg-background font-mono text-[11px] leading-5">
      {removed.map((line, i) => (
        <DiffLine key={`r-${i}`} kind="removed" line={line} />
      ))}
      {added.map((line, i) => (
        <DiffLine key={`a-${i}`} kind="added" line={line} />
      ))}
    </div>
  );
}

function DiffLine({
  kind,
  line,
}: {
  kind: "added" | "removed";
  line: string;
}) {
  return (
    <div
      className={cn(
        "flex gap-2 whitespace-pre-wrap break-all px-2",
        kind === "added"
          ? "bg-[color:var(--success)]/10 text-[color:var(--success)]"
          : "bg-destructive/10 text-destructive",
      )}
    >
      <span className="select-none opacity-60">
        {kind === "added" ? "+" : "−"}
      </span>
      <span className="flex-1 text-foreground/90">{line || " "}</span>
    </div>
  );
}
