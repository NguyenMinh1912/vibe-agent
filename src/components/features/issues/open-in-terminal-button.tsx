"use client";

import { Loader2, Terminal as TerminalIcon } from "lucide-react";
import { useState } from "react";

import { useGlobalTerminal } from "@/components/features/terminal/global-terminal-provider";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiClientError, openIssueTerminalRequest } from "@/lib/api-client";

type Props = {
  issueId: string;
  onOpened?: () => void;
};

export function OpenInTerminalButton({ issueId, onOpened }: Props) {
  const { attachTab } = useGlobalTerminal();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setBusy(true);
    setError(null);
    try {
      const term = await openIssueTerminalRequest(issueId);
      attachTab(term);
      onOpened?.();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to open terminal",
      );
    } finally {
      setBusy(false);
    }
  }

  const tooltip = error
    ? error
    : busy
      ? "Preparing worktree…"
      : "Open terminal in worktree";

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleClick}
            disabled={busy}
            aria-label="Open terminal in worktree"
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <TerminalIcon className="size-4" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
