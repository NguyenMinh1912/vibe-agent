"use client";

import { KeyRound, PlayCircle, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/date-format";
import type { CicdWorkflowSummaryDTO } from "@/lib/validations/ci-cd-schema";

import { CreateWorkflowDialog } from "./create-workflow-dialog";
import { RunStatusBadge } from "./run-status-badge";

export function WorkflowListPanel({
  projectId,
  workflows,
}: {
  projectId: string;
  workflows: CicdWorkflowSummaryDTO[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold">Workflows</h2>
          <p className="text-xs text-muted-foreground">
            Manually-triggered pipelines defined in YAML.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" asChild>
            <Link href={`/projects/${projectId}/ci-cd/credentials`}>
              <KeyRound className="size-4" />
              Credentials
            </Link>
          </Button>
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" />
            New workflow
          </Button>
        </div>
      </div>

      {workflows.length === 0 ? (
        <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          No workflows yet. Click &ldquo;New workflow&rdquo; to create one.
        </div>
      ) : (
        <div className="divide-y rounded-md border">
          {workflows.map((wf) => (
            <Link
              key={wf.id}
              href={`/projects/${projectId}/ci-cd/${wf.id}`}
              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/50"
            >
              <PlayCircle className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{wf.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  on <span className="font-mono">{wf.branch}</span>
                  {wf.lastRun && (
                    <>
                      {" · "}last run {formatDateTime(wf.lastRun.createdAt)}
                    </>
                  )}
                </div>
              </div>
              {wf.lastRun && <RunStatusBadge status={wf.lastRun.status} />}
            </Link>
          ))}
        </div>
      )}

      <CreateWorkflowDialog
        projectId={projectId}
        open={open}
        onOpenChange={setOpen}
      />
    </div>
  );
}
