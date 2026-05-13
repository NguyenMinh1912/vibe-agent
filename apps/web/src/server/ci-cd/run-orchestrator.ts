import "server-only";

import type { WorkflowSpec } from "@/lib/ci-cd/spec-schema";
import { getHostClient } from "@/server/host";

import {
  findRunById,
  listStepRunsByRun,
  updateRun,
  updateStepRun,
} from "./repository";
import { resolveCredential } from "./ssh-credential.service";

/**
 * Sequential step orchestrator. Runs in the background after a manual
 * trigger; we don't await it from the route. Errors are caught and
 * surfaced as a failed run row so the UI can show what happened.
 *
 * Resolves SSH credentials by name at trigger time. Missing credentials
 * fail the step with a clear message rather than letting the host error
 * out on a confusing keyfile path.
 */
export async function runOrchestrator(input: {
  runId: string;
  projectId: string;
  repoPath: string;
  workflowName: string;
  spec: WorkflowSpec;
}): Promise<void> {
  const { runId, projectId, repoPath, workflowName, spec } = input;
  const host = getHostClient();

  let worktreePath: string | null = null;
  let firstFailureExitCode: number | null = null;
  let allSucceeded = true;

  try {
    await updateRun(runId, { status: "running", startedAt: new Date() });

    const { worktreePath: wt } = await host.ensureCiCdWorktree({
      runId,
      repoPath,
      baseBranch: spec.branch,
    });
    worktreePath = wt;
    await updateRun(runId, { worktreePath: wt });

    const stepRows = await listStepRunsByRun(runId);

    for (let i = 0; i < spec.steps.length; i++) {
      const step = spec.steps[i]!;
      const stepRow = stepRows[i];
      if (!stepRow) {
        throw new Error(`step row for index ${i} not found`);
      }

      if (await isCancelled(runId)) return;

      if (firstFailureExitCode != null) {
        await updateStepRun(stepRow.id, { status: "skipped" });
        continue;
      }

      await updateStepRun(stepRow.id, {
        status: "running",
        startedAt: new Date(),
      });

      try {
        let resolvedCredential: Awaited<
          ReturnType<typeof resolveCredential>
        > | undefined;
        if (step.type === "ssh") {
          resolvedCredential = await resolveCredential({
            projectId,
            name: step.credential,
          });
        }

        const { tmuxSessionName, logPath } = await host.startCiCdStep({
          runId,
          stepRunId: stepRow.id,
          worktreePath: wt,
          step,
          resolvedCredential,
        });
        await updateStepRun(stepRow.id, { tmuxSessionName, logPath });

        const { exitCode, logOffset } = await host.waitCiCdStep({
          stepRunId: stepRow.id,
          tmuxSessionName,
          logPath,
        });

        // If a cancel landed while we were waiting on tmux, leave the
        // step row alone — the cancel route already set it to
        // "cancelled" and reading back the exit code from a killed
        // process would write the wrong status.
        if (await isCancelled(runId)) return;

        await updateStepRun(stepRow.id, {
          status: exitCode === 0 ? "success" : "failed",
          exitCode,
          logOffset,
          finishedAt: new Date(),
        });

        if (exitCode !== 0) {
          allSucceeded = false;
          if (!step.continueOnError) {
            firstFailureExitCode = exitCode;
          }
        }
      } catch (err) {
        if (await isCancelled(runId)) return;
        await updateStepRun(stepRow.id, {
          status: "failed",
          exitCode: 1,
          finishedAt: new Date(),
        });
        allSucceeded = false;
        firstFailureExitCode = 1;
        console.error("[ci-cd] step failed", err);
      }
    }

    if (await isCancelled(runId)) return;

    const finalize = worktreePath
      ? await host.finalizeCiCdRun({
          runId,
          worktreePath,
          workflowName,
          allStepsSucceeded: allSucceeded,
        })
      : { filesChanged: 0, commitSha: null };

    await updateRun(runId, {
      status: allSucceeded ? "success" : "failed",
      exitCode: firstFailureExitCode ?? 0,
      filesChanged: finalize.filesChanged,
      commitSha: finalize.commitSha,
      finishedAt: new Date(),
    });
  } catch (err) {
    if (await isCancelled(runId)) return;
    console.error("[ci-cd] orchestrator failed", err);
    await updateRun(runId, {
      status: "failed",
      finishedAt: new Date(),
    });
    // Sweep step rows the loop never reached so the UI doesn't render
    // "Waiting for step to start…" forever on an already-failed run.
    const stepRows = await listStepRunsByRun(runId);
    for (const s of stepRows) {
      if (s.status === "pending" || s.status === "running") {
        await updateStepRun(s.id, {
          status: "cancelled",
          finishedAt: new Date(),
        });
      }
    }
  }
}

async function isCancelled(runId: string): Promise<boolean> {
  const row = await findRunById(runId);
  return row?.status === "cancelled";
}
