"use client";

import { Square } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cancelRunRequest, getRunRequest } from "@/lib/api-client";
import { ApiClientError } from "@/lib/api-client/fetch";
import { formatDateTime } from "@/lib/date-format";
import type { CicdRunDetailDTO } from "@/lib/validations/ci-cd-schema";

import { RunStatusBadge } from "./run-status-badge";
import { StepLogViewer } from "./step-log-viewer";
import { StepStatusBadge } from "./step-status-badge";

export function RunDetailPanel({
  initialRun,
}: {
  initialRun: CicdRunDetailDTO;
}) {
  const [run, setRun] = useState(initialRun);
  // `null` means "no manual override yet — auto-follow the active step".
  // Once the user clicks a step we pin to their choice instead of jumping
  // away as later steps start running.
  const [pinnedStepId, setPinnedStepId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const inFlight =
    run.status === "pending" ||
    run.status === "running" ||
    run.steps.some((s) => s.status === "running");

  async function handleCancel() {
    if (!confirm("Cancel this run?")) return;
    setCancelling(true);
    try {
      const updated = await cancelRunRequest(run.id);
      setRun((prev) => ({ ...prev, ...updated }));
      toast.success("Cancellation requested");
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to cancel run",
      );
    } finally {
      setCancelling(false);
    }
  }

  useEffect(() => {
    if (!inFlight) return;
    const handle = setInterval(async () => {
      try {
        const fresh = await getRunRequest(run.id);
        setRun(fresh);
      } catch {
        // ignore transient errors
      }
    }, 1500);
    return () => clearInterval(handle);
  }, [inFlight, run.id]);

  const autoFollowId = pickInterestingStep(run) ?? run.steps[0]?.id;
  const effectiveStepId = pinnedStepId ?? autoFollowId;
  const selectedStep =
    run.steps.find((s) => s.id === effectiveStepId) ?? run.steps[0];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center gap-3 rounded-md border bg-card p-4">
        <RunStatusBadge status={run.status} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">
            {run.workflowName}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {formatDateTime(run.createdAt)} · branch{" "}
            <span className="font-mono">{run.branchName}</span>
          </div>
        </div>
        {run.exitCode != null && (
          <span className="font-mono text-xs text-muted-foreground">
            exit {run.exitCode}
          </span>
        )}
        {run.filesChanged != null && run.filesChanged > 0 && (
          <span className="text-xs text-muted-foreground">
            {run.filesChanged} file{run.filesChanged === 1 ? "" : "s"} changed
          </span>
        )}
        {run.commitSha && (
          <span className="font-mono text-xs text-muted-foreground">
            commit {run.commitSha.slice(0, 8)}
          </span>
        )}
        {inFlight && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleCancel}
            disabled={cancelling}
          >
            <Square className="size-3.5" />
            {cancelling ? "Cancelling…" : "Cancel"}
          </Button>
        )}
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px,1fr]">
        <aside className="space-y-1 rounded-md border bg-card p-2">
          {run.steps.map((step, i) => {
            const active = step.id === selectedStep?.id;
            return (
              <Button
                key={step.id}
                variant="ghost"
                onClick={() => setPinnedStepId(step.id)}
                className={`w-full justify-start gap-2 text-left text-xs ${active ? "bg-accent" : ""}`}
              >
                <span className="font-mono text-muted-foreground">
                  {i + 1}.
                </span>
                <span className="min-w-0 flex-1 truncate">{step.name}</span>
                <StepStatusBadge status={step.status} />
              </Button>
            );
          })}
        </aside>

        <section className="min-w-0">
          {selectedStep ? (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h3 className="text-sm font-medium">{selectedStep.name}</h3>
                <span className="text-xs text-muted-foreground">
                  {selectedStep.type}
                  {selectedStep.exitCode != null && (
                    <> · exit {selectedStep.exitCode}</>
                  )}
                </span>
              </div>
              <StepLogViewer
                runId={run.id}
                stepRunId={selectedStep.id}
                stepStatus={selectedStep.status}
                hasLogs={selectedStep.hasLogs}
              />
            </div>
          ) : (
            <div className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
              No steps in this run.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

// Default selection: prefer the running step, else the first failed, else
// the last step that actually produced logs (terminal run — show the
// freshest output). Falls back to the first step so a freshly triggered
// run lands on step 1 instead of the empty log of the trailing step.
function pickInterestingStep(run: CicdRunDetailDTO): string | undefined {
  const running = run.steps.find((s) => s.status === "running");
  if (running) return running.id;
  const failed = run.steps.find((s) => s.status === "failed");
  if (failed) return failed.id;
  for (let i = run.steps.length - 1; i >= 0; i--) {
    if (run.steps[i]!.hasLogs) return run.steps[i]!.id;
  }
  return run.steps[0]?.id;
}
