import type {
  CicdPostStepInput,
  CicdRemoveWorktreeRequest,
  CicdStartRunRequest,
  CicdStepInput,
} from "@vibe/host-protocol";

import { createCicdLogger } from "./log";
import * as repo from "./repository";
import { CicdRunController, type ParsedStep } from "./run-controller";
import * as exec from "./step-executor";
// Side-effect import: populates the step-strategy registry at module
// load so the dispatch in `process-step.ts:spawnStep` resolves every
// known kind before the first RPC arrives.
import "./steps";

const log = createCicdLogger("ci-cd-runtime");

/**
 * Composition root for the host's CI/CD runtime. Holds the Map of
 * active controllers keyed by `runId`. Mirrors `agent/runtime.ts`.
 *
 * `startRun` is idempotent: a second call with the same `runId`
 * returns `{ accepted: true }` without spawning a duplicate
 * controller — protects against WS reconnect-mid-RPC retries (plan
 * §12 risk 2).
 */

const controllers = new Map<string, CicdRunController>();

function deregister(runId: string): void {
  controllers.delete(runId);
}

export function startRun(payload: CicdStartRunRequest): { accepted: true } {
  if (controllers.has(payload.runId)) {
    log.info("startRun: already-active run, returning accepted (idempotent)", {
      runId: payload.runId,
    });
    return { accepted: true };
  }

  const postSteps = payload.postSteps ?? [];
  log.info("startRun: accepted", {
    runId: payload.runId,
    workflow: payload.workflowName,
    baseBranch: payload.baseBranch,
    repoPath: payload.repoPath,
    steps: payload.steps.length,
    postSteps: postSteps.length,
  });

  // Persist the run + step rows up-front so any subsequent crash leaves
  // them visible to the reconciler. `insertRunState` is idempotent —
  // if a previous call inserted but didn't finish wiring the
  // controller, we replay the insert (no-op via ON CONFLICT) and rebuild.
  const inserted = repo.insertRunState({
    runId: payload.runId,
    workflowName: payload.workflowName,
    repoPath: payload.repoPath,
    baseBranch: payload.baseBranch,
  });
  if (inserted) {
    for (const step of payload.steps) {
      repo.insertStepState({
        stepRunId: step.stepRunId,
        runId: payload.runId,
        stepIndex: step.index,
        type: step.kind,
        name: step.name,
        stepJson: serialiseStep(step),
        phase: "main",
      });
    }
    for (const step of postSteps) {
      repo.insertStepState({
        stepRunId: step.stepRunId,
        runId: payload.runId,
        stepIndex: step.index,
        type: step.kind,
        name: step.name,
        stepJson: serialisePostStep(step),
        phase: "post",
      });
    }
    log.info("startRun: persisted run + step rows", {
      runId: payload.runId,
      steps: payload.steps.length,
      postSteps: postSteps.length,
    });
  } else {
    log.info("startRun: run row already present, rewiring controller", {
      runId: payload.runId,
    });
  }

  const parsedSteps = sortByIndex(payload.steps);
  const controller = new CicdRunController({
    runId: payload.runId,
    repoPath: payload.repoPath,
    baseBranch: payload.baseBranch,
    workflowName: payload.workflowName,
    steps: parsedSteps,
    postSteps,
    onFinished: deregister,
  });
  controllers.set(payload.runId, controller);
  controller.start();
  return { accepted: true };
}

export function cancelRun(runId: string): { accepted: true } {
  const hasController = controllers.has(runId);
  log.info("cancelRun: accepted", { runId, hasController });
  // Persist the cancel flag even if we don't have a controller (e.g.
  // the run finished + drained before the cancel arrived but web's
  // state is stale). Idempotent: subsequent emit_run_finished calls
  // see the flag but the run is already terminal.
  repo.requestCancel(runId);
  const controller = controllers.get(runId);
  if (controller) controller.cancel();
  return { accepted: true };
}

export async function removeWorktree(
  payload: CicdRemoveWorktreeRequest,
): Promise<{ ok: true }> {
  log.info("removeWorktree: accepted", {
    runId: payload.runId,
    worktreePath: payload.worktreePath,
  });
  const controller = controllers.get(payload.runId);
  if (controller) {
    await controller.dispose();
    controllers.delete(payload.runId);
  }
  await exec.removeCiCdWorktree({
    runId: payload.runId,
    repoPath: payload.repoPath,
    worktreePath: payload.worktreePath,
  });
  repo.deleteRunState(payload.runId);
  log.info("removeWorktree: done", { runId: payload.runId });
  return { ok: true };
}

export function isRunActive(runId: string): boolean {
  return controllers.has(runId);
}

export function getActiveControllers(): ReadonlyMap<string, CicdRunController> {
  return controllers;
}

/** Used by the reconciler. */
export function registerController(controller: CicdRunController): void {
  if (controllers.has(controller.runId)) return;
  controllers.set(controller.runId, controller);
}

function sortByIndex(steps: CicdStepInput[]): ParsedStep[] {
  return [...steps].sort((a, b) => a.index - b.index);
}

/**
 * Persisted JSON for a step. We strip the SSH credential before
 * storing — the plaintext only lives in the live controller's memory
 * and the keyfile on disk. A host crash + reattach replays the loop
 * from the next step without needing the credential again (web will
 * have to re-trigger if the run hasn't reached its first ssh step).
 */
function serialiseStep(step: CicdStepInput): string {
  if (step.kind === "ssh") {
    const { credential: _drop, ...rest } = step;
    void _drop;
    return JSON.stringify(rest);
  }
  return JSON.stringify(step);
}

/**
 * Same as `serialiseStep` but for post steps — strip SSH plaintext.
 * Post steps don't survive a host crash via reattach (they only run
 * after the main DAG; a crash mid-main loses the post phase too), but
 * we still persist them so the UI can reconstruct the run shape.
 */
function serialisePostStep(step: CicdPostStepInput): string {
  if (step.kind === "ssh") {
    const { credential: _drop, ...rest } = step;
    void _drop;
    return JSON.stringify(rest);
  }
  return JSON.stringify(step);
}
