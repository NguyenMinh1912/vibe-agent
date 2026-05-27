"use client";

import { useCallback } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { request } from "@/lib/ws/client";

// Quick-action bar for the session terminal. Each button writes raw bytes
// to the PTY over the same input pipe xterm uses, so the CLI sees it as if
// the user had typed it. Slash commands carry a trailing carriage return so
// they execute immediately; Esc just sends the escape key.
type QuickAction = {
  label: string;
  title: string;
  seq: string;
};

const QUICK_ACTIONS: ReadonlyArray<QuickAction> = [
  { label: "Esc", title: "Escape — cancel the current prompt", seq: "\x1b" },
  { label: "/clear", title: "Clear conversation history", seq: "/clear\r" },
  {
    label: "/compact",
    title: "Compact the conversation context",
    seq: "/compact\r",
  },
  { label: "/context", title: "Show context usage", seq: "/context\r" },
  { label: "/status", title: "Show session status", seq: "/status\r" },
];

type Props = {
  sessionId: string;
};

export function TerminalQuickActions({ sessionId }: Props) {
  const send = useCallback(
    (seq: string) => {
      void request("session-terminal-input", { sessionId, data: seq }).catch(
        () => undefined,
      );
    },
    [sessionId],
  );

  return (
    <div
      className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-border/60 bg-muted/30 px-2"
      role="toolbar"
      aria-label="Session quick actions"
    >
      <TooltipProvider delayDuration={300}>
        {QUICK_ACTIONS.map((action) => (
          <Tooltip key={action.label}>
            <TooltipTrigger asChild>
              <button
                type="button"
                // Don't steal focus from xterm so a soft keyboard (if open)
                // stays up between presses.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => send(action.seq)}
                aria-label={action.title}
                className={cn(
                  "flex h-7 shrink-0 items-center justify-center rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground transition-colors hover:bg-muted",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                )}
              >
                {action.label}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{action.title}</TooltipContent>
          </Tooltip>
        ))}
      </TooltipProvider>
    </div>
  );
}
