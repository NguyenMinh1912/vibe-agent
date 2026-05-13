"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createWorkflowRequest } from "@/lib/api-client";
import { ApiClientError } from "@/lib/api-client/fetch";

import { DEFAULT_WORKFLOW_SPEC } from "./default-spec";

export function CreateWorkflowDialog({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [spec, setSpec] = useState(DEFAULT_WORKFLOW_SPEC);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    setSubmitting(true);
    try {
      const workflow = await createWorkflowRequest(projectId, { spec });
      toast.success("Workflow created");
      onOpenChange(false);
      router.push(`/projects/${projectId}/ci-cd/${workflow.id}`);
      router.refresh();
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : "Failed to create workflow";
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>New CI/CD workflow</DialogTitle>
          <DialogDescription>
            Define the workflow in YAML. Edit the steps after saving.
          </DialogDescription>
        </DialogHeader>
        <textarea
          value={spec}
          onChange={(e) => setSpec(e.target.value)}
          className="min-h-[280px] w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          spellCheck={false}
        />
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? "Creating…" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
