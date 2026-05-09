"use client";

import { Loader2 } from "lucide-react";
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setBusy(true);
    setError(null);
    try {
      const result = await openIssueWorktreeInEditorRequest(issueId);
      // When the project is configured with an SSH host, the server returns
      // a vscode-remote URL — navigating to it lets the user's *local* VS
      // Code (with Remote-SSH) connect back to the host. Otherwise `code`
      // was already spawned on the server and there's nothing to do.
      if (result.url) {
        window.location.href = result.url;
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to open VS Code",
      );
    } finally {
      setBusy(false);
    }
  }

  const tooltip = error
    ? error
    : busy
      ? "Preparing worktree…"
      : "Open worktree in VS Code";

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
            {busy ? <Loader2 className="size-4 animate-spin" /> : <VSCodeIcon />}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function VSCodeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M23.15 2.587L18.21.21a1.494 1.494 0 0 0-1.705.29l-9.46 8.63-4.12-3.128a.999.999 0 0 0-1.276.057L.327 7.261A1 1 0 0 0 .326 8.74L3.899 12 .326 15.26a1 1 0 0 0 .001 1.479L1.65 17.94a.999.999 0 0 0 1.276.057l4.12-3.128 9.46 8.63a1.492 1.492 0 0 0 1.704.29l4.942-2.377A1.5 1.5 0 0 0 24 20.06V3.939a1.5 1.5 0 0 0-.85-1.352zm-5.146 14.861L10.826 12l7.178-5.448v10.896z"
        fill="#007ACC"
      />
    </svg>
  );
}
