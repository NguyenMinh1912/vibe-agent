"use client";

import { useEffect, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import { Button } from "@/components/ui/button";
import { ApiClientError, deleteDocumentRequest } from "@/lib/api-client";
import type { DocumentDTO } from "@/lib/validations/document-schema";

type Props = {
  /** When non-null the dialog is open and targets this doc. */
  doc: DocumentDTO | null;
  onOpenChange: (open: boolean) => void;
  onDeleted: (id: string) => void;
};

export function DeleteIssueDocDialog({ doc, onOpenChange, onDeleted }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!doc) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale error/busy state when the dialog target is reset
      setError(null);
      setBusy(false);
    }
  }, [doc]);

  async function confirm() {
    if (!doc) return;
    setBusy(true);
    setError(null);
    try {
      await deleteDocumentRequest(doc.id);
      onDeleted(doc.id);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to delete doc",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={Boolean(doc)}
      onOpenChange={(next) => {
        if (busy) return;
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this doc?</DialogTitle>
          <DialogDescription>
            {doc
              ? `“${doc.title}” will be permanently removed. This action cannot be undone.`
              : null}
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
