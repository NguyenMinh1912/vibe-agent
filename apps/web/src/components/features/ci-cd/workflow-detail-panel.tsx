"use client";

import { Play, Save, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  deleteRunRequest,
  deleteWorkflowRequest,
  listRunsRequest,
  triggerRunRequest,
  updateWorkflowRequest,
  validateWorkflowRequest,
  type ValidateResult,
} from "@/lib/api-client";
import { ApiClientError } from "@/lib/api-client/fetch";
import { formatDateTime } from "@/lib/date-format";
import type {
  CicdRunSummaryDTO,
  CicdWorkflowDTO,
} from "@/lib/validations/ci-cd-schema";

import { RunStatusBadge } from "./run-status-badge";

export function WorkflowDetailPanel({
  projectId,
  workflow,
  initialRuns,
}: {
  projectId: string;
  workflow: CicdWorkflowDTO;
  initialRuns: CicdRunSummaryDTO[];
}) {
  const router = useRouter();
  const [spec, setSpec] = useState(workflow.spec);
  const [savedSpec, setSavedSpec] = useState(workflow.spec);
  const [validation, setValidation] = useState<ValidateResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [runs, setRuns] = useState(initialRuns);

  const dirty = spec !== savedSpec;
  const valid = validation?.ok ?? true;

  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(async () => {
      try {
        const result = await validateWorkflowRequest(projectId, spec);
        if (!cancelled) setValidation(result);
      } catch {
        // ignore — server errors surface elsewhere
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [spec, projectId]);

  // Light polling for in-flight runs so the user sees state changes
  // without manual refresh. Stops once nothing is in progress.
  useEffect(() => {
    const hasInFlight = runs.some(
      (r) => r.status === "pending" || r.status === "running",
    );
    if (!hasInFlight) return;
    const handle = setInterval(async () => {
      try {
        const fresh = await listRunsRequest(workflow.id);
        setRuns(fresh);
      } catch {
        // ignore transient failure
      }
    }, 1500);
    return () => clearInterval(handle);
  }, [runs, workflow.id]);

  async function handleSave() {
    setSaving(true);
    try {
      const updated = await updateWorkflowRequest(workflow.id, { spec });
      setSavedSpec(updated.spec);
      toast.success("Workflow saved");
      router.refresh();
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to save",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRun() {
    setTriggering(true);
    try {
      const run = await triggerRunRequest(workflow.id);
      toast.success("Run started");
      router.push(`/projects/${projectId}/ci-cd/runs/${run.id}`);
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to start run",
      );
    } finally {
      setTriggering(false);
    }
  }

  async function handleDelete() {
    if (
      !confirm(
        `Delete workflow "${workflow.name}"? This also deletes its run history.`,
      )
    ) {
      return;
    }
    try {
      await deleteWorkflowRequest(workflow.id);
      toast.success("Workflow deleted");
      router.push(`/projects/${projectId}/ci-cd`);
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to delete",
      );
    }
  }

  async function handleDeleteRun(e: React.MouseEvent, runId: string) {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm("Delete this run and its worktree?")) return;
    try {
      await deleteRunRequest(runId);
      setRuns((prev) => prev.filter((r) => r.id !== runId));
      toast.success("Run deleted");
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to delete run",
      );
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">{workflow.name}</h2>
          <p className="text-xs text-muted-foreground">
            {validation?.ok
              ? `branch: ${validation.branch} · ${validation.stepCount} step(s)`
              : "Edit the YAML below to define this workflow."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={handleDelete} title="Delete workflow">
            <Trash2 className="size-4" />
          </Button>
          <Button variant="ghost" onClick={handleSave} disabled={!dirty || saving}>
            <Save className="size-4" />
            {saving ? "Saving…" : "Save"}
          </Button>
          <Button onClick={handleRun} disabled={triggering || dirty || !valid}>
            <Play className="size-4" />
            {triggering ? "Starting…" : "Run"}
          </Button>
        </div>
      </div>

      <div>
        <textarea
          value={spec}
          onChange={(e) => setSpec(e.target.value)}
          className="min-h-[360px] w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          spellCheck={false}
        />
        {validation && !validation.ok && (
          <div className="mt-2 space-y-1 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs">
            {validation.errors.map((err, i) => (
              <div key={i} className="font-mono">
                line {err.line}:{err.col} — {err.message}
                {err.path.length > 0 && (
                  <span className="text-muted-foreground">
                    {" "}
                    at {err.path.join(".")}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold">Recent runs</h3>
        {runs.length === 0 ? (
          <div className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
            No runs yet. Click Run to trigger one.
          </div>
        ) : (
          <div className="divide-y rounded-md border">
            {runs.map((run) => (
              <Link
                key={run.id}
                href={`/projects/${projectId}/ci-cd/runs/${run.id}`}
                className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-accent/50"
              >
                <RunStatusBadge status={run.status} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs text-muted-foreground">
                    {formatDateTime(run.createdAt)}
                    {run.branchName && (
                      <>
                        {" · "}
                        <span className="font-mono">{run.branchName}</span>
                      </>
                    )}
                  </div>
                </div>
                {run.exitCode != null && (
                  <span className="text-xs font-mono text-muted-foreground">
                    exit {run.exitCode}
                  </span>
                )}
                {run.filesChanged != null && run.filesChanged > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {run.filesChanged} file{run.filesChanged === 1 ? "" : "s"} changed
                  </span>
                )}
                {run.status !== "pending" && run.status !== "running" && (
                  <button
                    type="button"
                    onClick={(e) => handleDeleteRun(e, run.id)}
                    aria-label="Delete run"
                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
