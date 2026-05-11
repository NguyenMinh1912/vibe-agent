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
import { ApiClientError, deleteHostRequest } from "@/lib/api-client";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hostId: string | null;
  hostName?: string;
  onDeleted: (deletedId: string) => void;
};

export function DeleteHostDialog({
  open,
  onOpenChange,
  hostId,
  hostName,
  onDeleted,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!hostId) return;
    setBusy(true);
    setError(null);
    try {
      await deleteHostRequest(hostId);
      setBusy(false);
      onDeleted(hostId);
      onOpenChange(false);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof ApiClientError ? err.message : "Failed to delete host",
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
          <DialogTitle>Delete this host?</DialogTitle>
          <DialogDescription>
            {hostName
              ? `“${hostName}” will be removed and its API key revoked. Any session currently running on it will be detached.`
              : "The host will be removed and its API key revoked. Any session currently running on it will be detached."}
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
            {busy ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
