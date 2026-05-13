import "server-only";

import { createHash } from "node:crypto";

import { ApiError } from "@/lib/api";
import { parseWorkflowSpec } from "@/lib/ci-cd/spec-parse";
import type { WorkflowSpec } from "@/lib/ci-cd/spec-schema";
import {
  toRunSummaryDTO,
  toStepRunDTO,
  type CicdRunDetailDTO,
  type CicdRunSummaryDTO,
} from "@/lib/validations/ci-cd-schema";
import { cancelCiCdStep, removeCiCdWorktree } from "@/server/ci-cd/host";
import { currentHostId } from "@/server/host";
import { findProjectById } from "@/server/projects/project.repository";

import { runOrchestrator } from "./run-orchestrator";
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
    hostId: currentHostId() ?? null,
  });

  // Create the step_run rows up front so the UI has something to render
  // immediately. Status flips to running/skipped/etc. as the orchestrator
  // walks them.
  for (let i = 0; i < spec.steps.length; i++) {
    const step = spec.steps[i]!;
    await insertStepRun({
      runId: run.id,
      stepIndex: i,
      stepId: deriveStepId(step.name, i),
      type: step.type,
      name: step.name,
      status: "pending",
    });
  }

  // Detach the orchestrator. We don't await it so the trigger route can
  // respond immediately; orchestrator errors are caught and surfaced as
  // a failed run.
  void runOrchestrator({
    runId: run.id,
    projectId: project.id,
    repoPath: project.repoPath,
    workflowName: workflow.name,
    spec,
  });

  return toRunSummaryDTO(run);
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

  // Mark every non-terminal step as cancelled. The currently-running
  // step's tmux session gets a SIGKILL below so its waitCiCdStep
  // returns; the orchestrator's post-wait check then no-ops because the
  // row is already terminal.
  const stepRows = await listStepRunsByRun(id);
  for (const s of stepRows) {
    if (s.status === "running") {
      if (s.tmuxSessionName) {
        await cancelCiCdStep({ tmuxSessionName: s.tmuxSessionName }).catch(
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
      await removeCiCdWorktree({
        runId: run.id,
        repoPath: project.repoPath,
        worktreePath: run.worktreePath,
      }).catch((err) => {
        // Worst case the worktree is left behind; the row still goes.
        // User can `git worktree prune` if they really care.
        console.warn("[ci-cd] removeCiCdWorktree failed", err);
      });
    }
  }

  await deleteRunRow(id);
}
