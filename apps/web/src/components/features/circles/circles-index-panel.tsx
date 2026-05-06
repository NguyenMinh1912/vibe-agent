"use client";

import { CircleDashed, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ApiClientError,
  deleteIssueCircleRequest,
} from "@/lib/api-client";
import type { IssueCircleDTO } from "@/lib/validations/issue-circle-schema";

import { CreateCircleDialog } from "./create-circle-dialog";

export function CirclesIndexPanel({
  projectId,
  initialCircles,
}: {
  projectId: string;
  initialCircles: IssueCircleDTO[];
}) {
  const router = useRouter();
  const [circles, setCircles] = useState(initialCircles);
  const [createOpen, setCreateOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleCreated(circle: IssueCircleDTO) {
    setCircles((prev) => [circle, ...prev]);
    router.refresh();
  }

  async function handleDelete(circleId: string) {
    if (!confirm("Delete this circle? Issues will not be deleted.")) return;
    setDeletingId(circleId);
    setError(null);
    try {
      await deleteIssueCircleRequest(projectId, circleId);
      setCircles((prev) => prev.filter((c) => c.id !== circleId));
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to delete circle",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {circles.length} {circles.length === 1 ? "circle" : "circles"}
        </p>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="size-3.5" />
          New circle
        </Button>
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {circles.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border/60 bg-muted/20 p-8 text-center text-sm text-muted-foreground">
          No circles yet. Create one to start grouping issues.
        </div>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-border/60">
          {circles.map((circle) => (
            <li
              key={circle.id}
              className="flex items-center gap-3 border-b border-border/60 px-3 py-2 last:border-b-0 hover:bg-muted/40"
            >
              <CircleDashed className="size-4 shrink-0 text-muted-foreground" />
              <Link
                href={`/projects/${projectId}/circles/${circle.id}`}
                className="flex min-w-0 flex-1 flex-col"
              >
                <span className="truncate text-sm font-medium">
                  {circle.name}
                </span>
                {circle.description ? (
                  <span className="truncate text-xs text-muted-foreground">
                    {circle.description}
                  </span>
                ) : null}
              </Link>
              <span className="shrink-0 text-xs text-muted-foreground">
                {circle.issueCount}{" "}
                {circle.issueCount === 1 ? "issue" : "issues"}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Delete ${circle.name}`}
                className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                disabled={deletingId === circle.id}
                onClick={() => handleDelete(circle.id)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <CreateCircleDialog
        open={createOpen}
        projectId={projectId}
        onOpenChange={setCreateOpen}
        onCreated={handleCreated}
      />
    </section>
  );
}
