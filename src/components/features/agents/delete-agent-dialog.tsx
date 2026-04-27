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
import { ApiClientError, deleteAgentRequest } from "@/lib/api-client";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentId: string | null;
  agentName?: string;
  onDeleted: (deletedId: string) => void;
};

export function DeleteAgentDialog({
  open,
  onOpenChange,
  agentId,
  agentName,
  onDeleted,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!agentId) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAgentRequest(agentId);
      setBusy(false);
      onDeleted(agentId);
      onOpenChange(false);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof ApiClientError ? err.message : "Failed to delete agent",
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
          <DialogTitle>Delete this agent?</DialogTitle>
          <DialogDescription>
            {agentName
              ? `“${agentName}” will be permanently removed. This action cannot be undone.`
              : "The agent will be permanently removed. This action cannot be undone."}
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
