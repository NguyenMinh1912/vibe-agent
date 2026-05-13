import "server-only";

import { cancelCiCdStep } from "./host";
import {
  listNonTerminalRuns,
  listStepRunsByRun,
  updateRun,
  updateStepRun,
} from "./repository";

/**
 * Finalises CI-CD runs that were still flagged `pending` / `running`
 * when the previous process died. The orchestrator runs in-process and
 * holds the run lifecycle in memory; a server restart kills the
 * orchestrator without giving it a chance to write a terminal status,
 * leaving the row stuck. Without this pass the user sees runs that
 * never leave "running" — there's no way to recover except editing
 * the DB by hand.
 *
 * For each stuck run we:
 *   - kill any tmux sessions the run still has registered, in case
 *     they outlived the process,
 *   - mark every non-terminal step row as `failed` so the per-step UI
 *     reflects the abort,
 *   - flip the run row to `failed` with `finishedAt = now`.
 *
 * Safe to run at startup before the request handlers go live: nothing
 * else is creating new runs at that moment, so we won't race a freshly
 * triggered "pending" row.
 */
export async function reconcileStuckCiCdRuns(): Promise<void> {
  const stuck = await listNonTerminalRuns();
  if (stuck.length === 0) return;

  for (const run of stuck) {
    try {
      const steps = await listStepRunsByRun(run.id);
      for (const step of steps) {
        if (step.status === "running" || step.status === "pending") {
          if (step.tmuxSessionName) {
            await cancelCiCdStep({
              tmuxSessionName: step.tmuxSessionName,
            }).catch(() => undefined);
          }
          await updateStepRun(step.id, {
            status: "failed",
            finishedAt: step.finishedAt ?? new Date(),
          });
        }
      }
      await updateRun(run.id, {
        status: "failed",
        finishedAt: run.finishedAt ?? new Date(),
      });
      console.log(`[ci-cd reconciler] finalised stuck run ${run.id}`);
    } catch (err) {
      console.error(
        `[ci-cd reconciler] failed to finalise run ${run.id}`,
        err,
      );
    }
  }
}
