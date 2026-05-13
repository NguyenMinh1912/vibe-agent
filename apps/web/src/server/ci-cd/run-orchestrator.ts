import "server-only";

import type { WorkflowSpec } from "@/lib/ci-cd/spec-schema";
import { getHostClient } from "@/server/host";

import { listStepRunsByRun, updateRun, updateStepRun } from "./repository";

/**
 * Sequential step orchestrator. Runs in the background after a manual
 * trigger; we don't await it from the route. Errors are caught and
 * surfaced as a failed run row so the UI can show what happened.
 *
 * v1 scope: script steps only. SSH steps are accepted by the parser but
 * the orchestrator will fail them with a clear message until credential
 * resolution lands.
 */
export async function runOrchestrator(input: {
  runId: string;
  repoPath: string;
  workflowName: string;
  spec: WorkflowSpec;
}): Promise<void> {
  const { runId, repoPath, workflowName, spec } = input;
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

      if (firstFailureExitCode != null) {
        await updateStepRun(stepRow.id, { status: "skipped" });
        continue;
      }

      // SSH credential resolution is a follow-up. Fail loudly so the user
      // sees what's missing rather than getting a confusing tmux error.
      if (step.type === "ssh") {
        await updateStepRun(stepRow.id, {
          status: "failed",
          exitCode: 1,
          startedAt: new Date(),
          finishedAt: new Date(),
        });
        allSucceeded = false;
        firstFailureExitCode = 1;
        continue;
      }

      await updateStepRun(stepRow.id, {
        status: "running",
        startedAt: new Date(),
      });

      try {
        const { tmuxSessionName, logPath } = await host.startCiCdStep({
          runId,
          stepRunId: stepRow.id,
          worktreePath: wt,
          step,
        });
        await updateStepRun(stepRow.id, { tmuxSessionName, logPath });

        const { exitCode, logOffset } = await host.waitCiCdStep({
          stepRunId: stepRow.id,
          tmuxSessionName,
          logPath,
        });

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
    console.error("[ci-cd] orchestrator failed", err);
    await updateRun(runId, {
      status: "failed",
      finishedAt: new Date(),
    });
  }
}
