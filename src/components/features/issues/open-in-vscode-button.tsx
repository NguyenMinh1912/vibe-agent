"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ApiClientError,
  openIssueWorktreeInEditorRequest,
} from "@/lib/api-client";

type Props = {
  issueId: string;
};

export function OpenInVSCodeButton({ issueId }: Props) {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("session") ?? undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setBusy(true);
    setError(null);
    try {
      await openIssueWorktreeInEditorRequest(issueId, sessionId);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to open VS Code",
      );
    } finally {
      setBusy(false);
    }
  }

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
            aria-label="Open worktree in VS Code"
          >
            <VSCodeIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {error ?? "Open worktree in VS Code"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function VSCodeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M17.86 2.34a1.5 1.5 0 0 1 1.66.31l3.6 3.45a1 1 0 0 1 0 1.45L7.94 21.4a1.5 1.5 0 0 1-1.94.13L1.6 18.4a1 1 0 0 1-.1-1.5L17 2.6c.28-.12.57-.21.86-.26ZM17.5 6.7 6.94 16.5l-2.4-1.8L15.1 5l2.4 1.7Zm1.5 11.6V5.7l3.5 3.35v5.9L19 18.3Z"
        fill="currentColor"
      />
    </svg>
  );
}
