/**
 * Backwards-compat barrel. The original 600-LOC `step-executor.ts` was
 * split during the VIBE-157 refactor into four focused files:
 *
 *  - `./worktree`        — git worktree lifecycle
 *  - `./process-step`    — ProcessHost-backed spawn / waitForExit / kill
 *                          (replaced the tmux-driven impl in VIBE-188)
 *  - `./ssh-credentials` — per-step keyfile writes + buildSshCommand
 *  - `./commit`          — auto-commit on finalize
 *
 * Existing callers (`runtime.ts`, `reconciler.ts`, `run-controller.ts`)
 * import this module as `import * as exec from "./step-executor"`, so
 * keeping the public surface as one re-export means no call-site churn.
 */

export {
  ensureCiCdWorktree,
  removeCiCdWorktree,
  type EnsureWorktreeInput,
  type EnsureWorktreeResult,
} from "./worktree";

export {
  killStep,
  spawnStep,
  stepProcessExists,
  waitForExit,
  type SpawnStepResult,
  type WaitForExitResult,
} from "./process-step";

export {
  removeCredentialTempfiles,
  sweepCredentialTempfiles,
} from "./ssh-credentials";

export {
  finalizeRun,
  type FinalizeRunInput,
  type FinalizeRunResult,
} from "./commit";
