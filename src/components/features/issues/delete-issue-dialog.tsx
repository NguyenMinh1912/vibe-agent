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
import { ApiClientError, deleteIssueRequest } from "@/lib/api-client";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Issue ids to delete. Length 1 = single delete, >1 = bulk. */
  issueIds: string[];
  /** Optional title preview when deleting a single issue. */
  issueTitle?: string;
  onDeleted: (deletedIds: string[]) => void;
};

export function DeleteIssueDialog({
  open,
  onOpenChange,
  issueIds,
  issueTitle,
  onDeleted,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const count = issueIds.length;
  const isBulk = count > 1;

  async function confirm() {
    setBusy(true);
    setError(null);
    const results = await Promise.allSettled(
      issueIds.map((id) => deleteIssueRequest(id)),
    );
    const succeeded: string[] = [];
    const failures: string[] = [];
    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        succeeded.push(issueIds[i]);
      } else {
        const reason = r.reason;
        const msg =
          reason instanceof ApiClientError ? reason.message : "Failed to delete";
        failures.push(msg);
      }
    });
    setBusy(false);
    if (succeeded.length > 0) onDeleted(succeeded);
    if (failures.length === 0) {
      onOpenChange(false);
    } else {
      setError(
        isBulk
          ? `Failed to delete ${failures.length} of ${count} issues. ${failures[0]}`
          : failures[0],
      );
    }
  }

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
          <DialogTitle>
            {isBulk ? `Delete ${count} issues?` : "Delete this issue?"}
          </DialogTitle>
          <DialogDescription>
            {isBulk
              ? "This permanently removes the selected issues, their sessions, and their git worktrees. This action cannot be undone."
              : issueTitle
                ? `“${issueTitle}” and all of its sessions and the issue's git worktree will be permanently removed. This action cannot be undone.`
                : "The issue and all of its sessions and git worktree will be permanently removed. This action cannot be undone."}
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
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={confirm}
            disabled={busy}
          >
            {busy ? "Deleting…" : isBulk ? `Delete ${count}` : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
