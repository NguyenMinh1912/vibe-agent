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
import { ApiClientError, deleteMcpServerRequest } from "@/lib/api-client";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverId: string | null;
  serverName?: string;
  onDeleted: (deletedId: string) => void;
};

export function DeleteMcpServerDialog({
  open,
  onOpenChange,
  serverId,
  serverName,
  onDeleted,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!serverId) return;
    setBusy(true);
    setError(null);
    try {
      await deleteMcpServerRequest(serverId);
      setBusy(false);
      onDeleted(serverId);
      onOpenChange(false);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to delete server",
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
          <DialogTitle>Delete this MCP server?</DialogTitle>
          <DialogDescription>
            {serverName
              ? `“${serverName}” and any per-agent allowlists for it will be permanently removed.`
              : "The server and any per-agent allowlists for it will be permanently removed."}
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
