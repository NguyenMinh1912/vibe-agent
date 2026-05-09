"use client";

import { Settings, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ApiClientError,
  deleteIssueCircleRequest,
} from "@/lib/api-client";
import type { IssueCircleDTO } from "@/lib/validations/issue-circle-schema";

import { EditCircleDialog } from "./edit-circle-dialog";

export function CircleHeaderActions({
  projectId,
  circle,
}: {
  projectId: string;
  circle: Pick<IssueCircleDTO, "id" | "name" | "description">;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  async function handleDelete() {
    if (
      !confirm(
        "Delete this circle? Linked issues will not be deleted, only the circle itself.",
      )
    )
      return;
    setSubmitting(true);
    setError(null);
    try {
      await deleteIssueCircleRequest(projectId, circle.id);
      router.push(`/projects/${projectId}/circles`);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to delete circle",
      );
      setSubmitting(false);
    }
  }

  return (
    <div className="flex shrink-0 items-center gap-2">
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setEditOpen(true)}
        disabled={submitting}
      >
        <Settings className="size-3.5" />
        Settings
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleDelete}
        disabled={submitting}
        className="text-destructive hover:text-destructive"
      >
        <Trash2 className="size-3.5" />
        Delete circle
      </Button>
      <EditCircleDialog
        open={editOpen}
        projectId={projectId}
        circle={circle}
        onOpenChange={setEditOpen}
      />
    </div>
  );
}
