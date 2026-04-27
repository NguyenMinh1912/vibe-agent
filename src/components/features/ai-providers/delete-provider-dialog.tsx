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
import { ApiClientError, deleteAiProviderRequest } from "@/lib/api-client";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  providerId: string | null;
  providerName?: string;
  onDeleted: (deletedId: string) => void;
};

export function DeleteProviderDialog({
  open,
  onOpenChange,
  providerId,
  providerName,
  onDeleted,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!providerId) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAiProviderRequest(providerId);
      setBusy(false);
      onDeleted(providerId);
      onOpenChange(false);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to delete provider",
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
          <DialogTitle>Delete this provider?</DialogTitle>
          <DialogDescription>
            {providerName
              ? `“${providerName}” and all its models will be permanently removed. This action cannot be undone.`
              : "The provider and all its models will be permanently removed. This action cannot be undone."}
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
