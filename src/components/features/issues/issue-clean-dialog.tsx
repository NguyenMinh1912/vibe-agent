"use client";

import { useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import { Button } from "@/components/ui/button";
import { ApiClientError, cleanupIssueRequest } from "@/lib/api-client";
import {
  type IssueStatus,
} from "@/lib/validations/issue-schema";

import { STATUS_LABEL_DB } from "./issue-display";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  issueId: string;
  /** The status the issue was just moved to. Drives the dialog copy. */
  status: IssueStatus;
  onCleaned?: () => void;
};

export function IssueCleanDialog({
  open,
  onOpenChange,
  issueId,
  status,
  onCleaned,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await cleanupIssueRequest(issueId);
      setBusy(false);
      onCleaned?.();
      onOpenChange(false);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof ApiClientError ? err.message : "Failed to clean up",
      );
    }
  }

  const statusLabel = STATUS_LABEL_DB[status];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (!next) setError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Clean up agent sessions and worktree?</DialogTitle>
          <DialogDescription>
            This issue is now {statusLabel}. Removing its agent sessions and
            git worktree frees disk space on the host. The issue and its
            history stay; only the running sessions and the worktree
            checkout are removed. This action cannot be undone.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            Keep them
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={confirm}
            disabled={busy}
          >
            {busy ? "Cleaning…" : "Clean up"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const ISSUE_END_STATUSES: ReadonlyArray<IssueStatus> = [
  "done",
  "cancelled",
];

export function isEndStatus(status: IssueStatus): boolean {
  return ISSUE_END_STATUSES.includes(status);
}
