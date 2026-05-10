"use client";

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import { useCallback } from "react";

import { cn } from "@/lib/utils";
import { request } from "@/lib/ws/client";

// Mobile soft keyboards lack Esc/Tab/arrows/Ctrl-combos, so this bar sends
// the matching ANSI sequence over the same input pipe xterm uses; the PTY
// sees it as if the user had typed it.
type Shortcut = {
  label: React.ReactNode;
  title: string;
  seq: string;
};

const SHORTCUTS: ReadonlyArray<Shortcut> = [
  { label: "Esc", title: "Escape", seq: "\x1b" },
  { label: "Tab", title: "Tab", seq: "\t" },
  { label: "↵", title: "Enter", seq: "\r" },
  {
    label: <ArrowUp className="size-3.5" aria-hidden />,
    title: "Up arrow",
    seq: "\x1b[A",
  },
  {
    label: <ArrowDown className="size-3.5" aria-hidden />,
    title: "Down arrow",
    seq: "\x1b[B",
  },
  {
    label: <ArrowLeft className="size-3.5" aria-hidden />,
    title: "Left arrow",
    seq: "\x1b[D",
  },
  {
    label: <ArrowRight className="size-3.5" aria-hidden />,
    title: "Right arrow",
    seq: "\x1b[C",
  },
  { label: "^C", title: "Ctrl+C (interrupt)", seq: "\x03" },
  { label: "^D", title: "Ctrl+D (EOF)", seq: "\x04" },
  { label: "^L", title: "Ctrl+L (clear)", seq: "\x0c" },
  { label: "Home", title: "Home", seq: "\x1b[H" },
  { label: "End", title: "End", seq: "\x1b[F" },
  { label: "PgUp", title: "Page Up", seq: "\x1b[5~" },
  { label: "PgDn", title: "Page Down", seq: "\x1b[6~" },
];

type Props = {
  terminalId: string | null;
};

export function TerminalMobileShortcuts({ terminalId }: Props) {
  const send = useCallback(
    (seq: string) => {
      if (!terminalId) return;
      void request("global-terminal-input", {
        terminalId,
        data: seq,
      }).catch(() => undefined);
    },
    [terminalId],
  );

  return (
    <div
      className="flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-muted/30 px-2 md:hidden"
      role="toolbar"
      aria-label="Terminal shortcut keys"
    >
      {SHORTCUTS.map((sc, idx) => (
        <button
          key={idx}
          type="button"
          // Prevent the tap from stealing focus from xterm so the soft
          // keyboard (if open) doesn't dismiss between presses.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => send(sc.seq)}
          disabled={!terminalId}
          title={sc.title}
          aria-label={sc.title}
          className={cn(
            "flex h-7 shrink-0 items-center justify-center rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground transition-colors hover:bg-muted",
            !terminalId && "cursor-not-allowed opacity-50",
          )}
        >
          {sc.label}
        </button>
      ))}
    </div>
  );
}
