import "server-only";

import { createHash } from "node:crypto";

import { ApiError } from "@/lib/api";
import { parseWorkflowSpec } from "@/lib/ci-cd/spec-parse";
import type { WorkflowSpec } from "@/lib/ci-cd/spec-schema";
import { env } from "@/config/env";
import {
  toRunSummaryDTO,
  toStepRunDTO,
  type CicdRunDetailDTO,
  type CicdRunSummaryDTO,
} from "@/lib/validations/ci-cd-schema";
import { cancelCiCdStep, removeCiCdWorktree } from "@/server/ci-cd/host";
import { currentHostId } from "@/server/host";
import { findProjectById } from "@/server/projects/project.repository";

import {
  cancelRunOnHost,
  removeRunOnHost,
  triggerRunOnHost,
} from "./host-trigger";
import { createCicdLogger } from "./log";
import { runOrchestrator } from "./run-orchestrator";

const log = createCicdLogger("ci-cd-service");
import {
  deleteRun as deleteRunRow,
  findRunById,
  findWorkflowById,
  insertRun,
  insertStepRun,
  listRunsByWorkflow,
  listStepRunsByRun,
  updateRun,
  updateStepRun,
} from "./repository";

export async function listRuns(
  workflowId: string,
): Promise<CicdRunSummaryDTO[]> {
  const rows = await listRunsByWorkflow(workflowId);
  return rows.map(toRunSummaryDTO);
}

export async function getRun(id: string): Promise<CicdRunDetailDTO> {
  const row = await findRunById(id);
  if (!row) throw ApiError.notFound("Run not found");
  const workflow = await findWorkflowById(row.workflowId);
  const steps = await listStepRunsByRun(row.id);
  return {
    ...toRunSummaryDTO(row),
    specSnapshot: row.specSnapshot,
    workflowName: workflow?.name ?? "(deleted)",
    triggeredBy: row.triggeredBy,
    steps: steps.map(toStepRunDTO),
  };
}

export async function triggerRun(input: {
  workflowId: string;
  triggeredBy: string | null;
}): Promise<CicdRunSummaryDTO> {
  const workflow = await findWorkflowById(input.workflowId);
  if (!workflow) throw ApiError.notFound("Workflow not found");
  const project = await findProjectById(workflow.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const parsed = parseWorkflowSpec(workflow.spec);
  if (!parsed.ok) {
    throw ApiError.unprocessable(
      "Workflow spec is invalid — fix it before triggering a run",
      { errors: parsed.errors },
    );
  }
  const spec: WorkflowSpec = parsed.spec;
  const resolved = parsed.resolved;

  const hostId = currentHostId() ?? null;
  if (env.CICD_RUN_ON_HOST && !hostId) {
    throw ApiError.unprocessable(
      "CICD_RUN_ON_HOST is enabled but no host is paired — register one " +
        "via /hosts or unset CICD_RUN_ON_HOST.",
    );
  }

  const run = await insertRun({
    workflowId: workflow.id,
    status: "pending",
    branchName: spec.branch,
    // Worktree path is allocated when the orchestrator creates the
    // worktree; stamp a placeholder that gets overwritten before the
    // first step runs. NOT NULL constraint requires a non-empty string.
    worktreePath: "",
    specSnapshot: workflow.spec,
    triggeredBy: input.triggeredBy,
    hostId,
  });

  log.info("triggerRun: run row inserted", {
    runId: run.id,
    workflowId: workflow.id,
    workflowName: workflow.name,
    hostId,
    onHost: env.CICD_RUN_ON_HOST,
    triggeredBy: input.triggeredBy,
    steps: spec.steps.length,
  });

  // Create the step_run rows up front so the UI has something to render
  // immediately. Status flips to running/skipped/etc. as the orchestrator
  // walks them. We iterate `resolved.steps` (not `spec.steps`) so each
  // parallel wrapper's children get their own row — they're first-class
  // DAG nodes once expanded.
  const stepRows = [] as Awaited<ReturnType<typeof insertStepRun>>[];
  for (let i = 0; i < resolved.steps.length; i++) {
    const step = resolved.steps[i]!;
    const row = await insertStepRun({
      runId: run.id,
      stepIndex: i,
      stepId: deriveStepId(step.name, i),
      type: step.type,
      name: step.name,
      status: "pending",
      phase: "main",
    });
    stepRows.push(row);
  }

  if (env.CICD_RUN_ON_HOST) {
    // Post-phase rows live in the same table with `phase: 'post'`.
    // Index continues past the main steps so the (runId, stepIndex)
    // unique key doesn't collide. Only inserted on the new path — the
    // legacy in-process orchestrator doesn't know about post steps and
    // would leave the rows pending forever.
    const postStepRows = [] as Awaited<ReturnType<typeof insertStepRun>>[];
    for (let i = 0; i < spec.post.length; i++) {
      const step = spec.post[i]!;
      const row = await insertStepRun({
        runId: run.id,
        stepIndex: resolved.steps.length + i,
        stepId: deriveStepId(step.name, resolved.steps.length + i),
        type: step.type,
        name: step.name,
        status: "pending",
        phase: "post",
      });
      postStepRows.push(row);
    }

    try {
      await triggerRunOnHost({
        runId: run.id,
        hostId: hostId!,
        projectId: project.id,
        repoPath: project.repoPath,
        workflowName: workflow.name,
        spec,
        resolvedSteps: resolved.steps,
        stepRows,
        postSteps: spec.post,
        postStepRows,
      });
    } catch (err) {
      // RPC failed — mark the run failed synchronously so the UI sees
      // it instead of a permanent `pending`, then surface 503 to the
      // caller. The host's own state stayed clean (the run.startRun
      // handler is the dedupe boundary).
      await markRunFailedOnTriggerError(run.id);
      log.error("host trigger failed, run marked failed", err, {
        runId: run.id,
        hostId,
      });
      throw ApiError.unprocessable(
        err instanceof ApiError
          ? err.message
          : "Host unreachable — could not start CI/CD run on the paired host.",
      );
    }
  } else {
    // Legacy path: detach the in-process orchestrator. We don't await it
    // so the trigger route can respond immediately; orchestrator errors
    // are caught and surfaced as a failed run.
    void runOrchestrator({
      runId: run.id,
      projectId: project.id,
      repoPath: project.repoPath,
      workflowName: workflow.name,
      spec,
    });
  }

  return toRunSummaryDTO(run);
}

async function markRunFailedOnTriggerError(runId: string): Promise<void> {
  await updateRun(runId, {
    status: "failed",
    finishedAt: new Date(),
  }).catch(() => undefined);
  const rows = await listStepRunsByRun(runId);
  for (const row of rows) {
    await updateStepRun(row.id, {
      status: "cancelled",
      finishedAt: new Date(),
    }).catch(() => undefined);
  }
}

function deriveStepId(name: string, index: number): string {
  return createHash("sha1").update(`${index}:${name}`).digest("hex").slice(0, 12);
}

export async function cancelRun(id: string): Promise<CicdRunSummaryDTO> {
  const run = await findRunById(id);
  if (!run) throw ApiError.notFound("Run not found");
  if (run.status !== "pending" && run.status !== "running") {
    throw ApiError.conflict(`Run is already ${run.status}`);
  }

  // Flip the row to cancelled FIRST so the orchestrator's post-step
  // status check sees the cancellation and stops marking subsequent
  // steps; otherwise a race between this update and the next step could
  // leave a stray "running"/"failed" step.
  await updateRun(id, { status: "cancelled", finishedAt: new Date() });

  if (env.CICD_RUN_ON_HOST && run.hostId) {
    // Host-routed path: ask the host to stop the controller. Its
    // outbox events will flip step rows to terminal status as they
    // wind down. We don't pre-emptively cancel step rows here so the
    // host's authoritative status (including `cancelled` with exit
    // code 137 for the active step) lands cleanly via the ingest.
    await cancelRunOnHost({ runId: id, hostId: run.hostId }).catch((err) => {
      // Host unreachable / not connected — log and proceed. The
      // reconciler will catch up when the host comes back.
      log.warn("host cancel RPC failed (will be reconciled)", {
        runId: id,
        hostId: run.hostId,
        err: err instanceof Error ? err.message : String(err),
      });
    });
  } else {
    // Legacy in-process path: mark every non-terminal step as
    // cancelled. The currently-running step's process gets a SIGKILL
    // below so its waitCiCdStep returns; the orchestrator's post-wait
    // check then no-ops because the row is already terminal.
    const stepRows = await listStepRunsByRun(id);
    for (const s of stepRows) {
      if (s.status === "running") {
        if (s.processName) {
          await cancelCiCdStep({ processName: s.processName }).catch(
            () => undefined,
          );
        }
        await updateStepRun(s.id, {
          status: "cancelled",
          finishedAt: new Date(),
        });
      } else if (s.status === "pending") {
        await updateStepRun(s.id, { status: "cancelled" });
      }
    }
  }

  const updated = await findRunById(id);
  return toRunSummaryDTO(updated ?? run);
}

export async function deleteRun(id: string): Promise<void> {
  const run = await findRunById(id);
  if (!run) throw ApiError.notFound("Run not found");
  if (run.status === "running" || run.status === "pending") {
    throw ApiError.conflict(
      "Cancel the run before deleting it so its worktree is freed cleanly",
    );
  }

  if (run.worktreePath) {
    const workflow = await findWorkflowById(run.workflowId);
    const project = workflow ? await findProjectById(workflow.projectId) : null;
    if (project) {
      if (env.CICD_RUN_ON_HOST && run.hostId) {
        // Host-routed path: host owns the worktree + the SQLite state
        // for this run. One RPC drops both.
        await removeRunOnHost({
          runId: run.id,
          hostId: run.hostId,
          repoPath: project.repoPath,
          worktreePath: run.worktreePath,
        }).catch((err) => {
          // Host unreachable; the worktree may be left behind. The
          // user can `git worktree prune` once the host is back.
          log.warn("host removeWorktree RPC failed (worktree may leak)", {
            runId: run.id,
            hostId: run.hostId,
            err: err instanceof Error ? err.message : String(err),
          });
        });
      } else {
        await removeCiCdWorktree({
          runId: run.id,
          repoPath: project.repoPath,
          worktreePath: run.worktreePath,
        }).catch((err) => {
          // Worst case the worktree is left behind; the row still goes.
          // User can `git worktree prune` if they really care.
          log.warn("removeCiCdWorktree failed (worktree may leak)", {
            runId: run.id,
            err: err instanceof Error ? err.message : String(err),
          });
        });
      }
    }
  }

  await deleteRunRow(id);
}
