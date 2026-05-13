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
import { currentHostId } from "@/server/host";
import { findProjectById } from "@/server/projects/project.repository";

import { runOrchestrator } from "./run-orchestrator";
import {
  findRunById,
  findWorkflowById,
  insertRun,
  insertStepRun,
  listRunsByWorkflow,
  listStepRunsByRun,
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
    repoPath: project.repoPath,
    workflowName: workflow.name,
    spec,
  });

  return toRunSummaryDTO(run);
}

function deriveStepId(name: string, index: number): string {
  return createHash("sha1").update(`${index}:${name}`).digest("hex").slice(0, 12);
}
