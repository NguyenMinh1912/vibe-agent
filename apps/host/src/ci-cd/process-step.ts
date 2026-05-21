import { stat, unlink } from "node:fs/promises";

import type {
  CicdScriptStepInput,
  CicdSshStepInput,
} from "@vibe/host-protocol";

import { processHost } from "../process";

import { createCicdLogger } from "./log";
import { ciCdLogPath, ciCdTmuxName } from "./paths";
import {
  buildSshCommand,
  writeSshKeyfileIfNeeded,
} from "./ssh-credentials";

const log = createCicdLogger("ci-cd-exec");

/**
 * ProcessHost-backed step execution for CI/CD runs. Replaces the
 * tmux-driven version (sleep 86400 + respawn-pane + exit sentinel),
 * which was working around a race between `tmux pipe-pane` and
 * fast-failing scripts. ProcessHost wires the log sink synchronously
 * before the child spawns, so the race is gone and the sentinel is
 * unnecessary.
 *
 * Public surface kept identical so step-lifecycle / reconciler /
 * run-controller need no churn here; the rename of `tmuxSessionName`
 * to `processName` is deferred to Phase 6's dedicated cleanup.
 */

export type SpawnStepResult = {
  /**
   * Stable identifier the run-controller stores on the step row and
   * later passes to `waitForExit` / `killStep`. The name is generated
   * by `ciCdTmuxName()` — kept as the same shape (`vibe-ci-<short>-<short>`)
   * so any in-flight rows on upgrade don't get confused.
   */
  tmuxSessionName: string;
  logPath: string;
};

export async function spawnStep(input: {
  runId: string;
  stepRunId: string;
  worktreePath: string;
  step: CicdScriptStepInput | CicdSshStepInput;
}): Promise<SpawnStepResult> {
  const { runId, stepRunId, worktreePath, step } = input;
  const name = ciCdTmuxName(runId, stepRunId);
  const logPath = ciCdLogPath(stepRunId);

  // Wipe any stale log left from an aborted prior run with the same
  // ids — append-mode createWriteStream would otherwise replay old
  // bytes to the tail subscriber.
  await unlink(logPath).catch(() => undefined);

  if (step.kind === "script") {
    const cwd = stepWorkingDir(worktreePath, step.workingDir);
    log.info("spawnStep: script", {
      runId,
      stepRunId,
      stepName: step.name,
      cwd,
      name,
      log: logPath,
    });
    await processHost.start({
      name,
      cwd,
      // Pass the user's script straight through to `/bin/sh -c`. No
      // sentinel wrapping needed — the child's natural exit code is
      // surfaced via `handle.exited`. `set -e` is *not* implied; users
      // who want fail-fast write it themselves, matching the prior
      // `set +e` default.
      command: step.script,
      env: step.env,
      logPath,
      mode: "batch",
    });
    return { tmuxSessionName: name, logPath };
  }

  // SSH step — write the credential's keyfile (if any) before spawning
  // so the shell can read it.
  await writeSshKeyfileIfNeeded(runId, stepRunId, step.credential);
  const remote = buildSshCommand({
    runId,
    stepRunId,
    step,
    credential: step.credential,
  });
  log.info("spawnStep: ssh", {
    runId,
    stepRunId,
    stepName: step.name,
    target: `${step.credential.user}@${step.credential.host}:${step.credential.port}`,
    authType: step.credential.authType,
    name,
    log: logPath,
  });
  await processHost.start({
    name,
    cwd: worktreePath,
    command: remote,
    logPath,
    mode: "batch",
  });
  return { tmuxSessionName: name, logPath };
}

export type WaitForExitResult = {
  exitCode: number;
  logOffset: number;
};

/**
 * Resolve when the spawned process exits or `signal` is aborted.
 * On abort, kill the process group and report exit code 137 (kill-9
 * convention). If the process isn't in the registry — host restart
 * happened between spawn and wait — also report 137, since we can't
 * reattach to anything that no longer exists in-memory.
 */
export async function waitForExit(
  input: { stepRunId: string; tmuxSessionName: string; logPath: string },
  signal?: AbortSignal,
): Promise<WaitForExitResult> {
  log.debug("waitForExit: waiting", {
    stepRunId: input.stepRunId,
    name: input.tmuxSessionName,
  });
  const handle = processHost.get(input.tmuxSessionName);
  if (!handle) {
    const logOffset = await fileSize(input.logPath);
    log.warn("waitForExit: process not in registry", {
      stepRunId: input.stepRunId,
      name: input.tmuxSessionName,
      logBytes: logOffset,
    });
    return { exitCode: 137, logOffset };
  }

  if (signal?.aborted) {
    await handle.kill("SIGKILL").catch(() => undefined);
    const logOffset = await fileSize(input.logPath);
    log.info("waitForExit: pre-aborted", {
      stepRunId: input.stepRunId,
      exitCode: 137,
      logBytes: logOffset,
    });
    return { exitCode: 137, logOffset };
  }

  // Race the natural exit against the abort signal. AbortController
  // is the canonical "user pressed cancel" notification; SIGKILL is
  // delivered via the handle so the kernel reaps the child quickly.
  const aborted = new Promise<"aborted">((resolve) => {
    signal?.addEventListener("abort", () => resolve("aborted"), {
      once: true,
    });
  });

  const result = await Promise.race([handle.exited, aborted]);

  if (result === "aborted") {
    await handle.kill("SIGKILL").catch(() => undefined);
    await handle.exited.catch(() => undefined);
    const logOffset = await fileSize(input.logPath);
    log.info("waitForExit: aborted", {
      stepRunId: input.stepRunId,
      exitCode: 137,
      logBytes: logOffset,
    });
    return { exitCode: 137, logOffset };
  }

  // `code === null` means the process was terminated by a signal we
  // didn't trigger. Treat any signal-death as 137 to match the prior
  // tmux behaviour for externally-killed steps.
  const exitCode = result.code ?? 137;
  const logOffset = await fileSize(input.logPath);
  log.info("waitForExit: clean exit", {
    stepRunId: input.stepRunId,
    exitCode,
    logBytes: logOffset,
  });
  return { exitCode, logOffset };
}

/**
 * Kill the process group for the given step name. Idempotent — a
 * second call after exit (or for an unknown name) is a no-op.
 */
export async function killStep(tmuxSessionName: string): Promise<void> {
  const handle = processHost.get(tmuxSessionName);
  if (!handle) return;
  await handle.kill("SIGKILL").catch(() => undefined);
}

/**
 * "Is this step still running?" Replaces `tmux has-session`. Async
 * for parity with the prior signature; the underlying lookup is a
 * synchronous in-memory map read.
 *
 * After a host restart the registry is empty, so this returns false
 * for every previously-running step — the reconciler then synthesises
 * a `step_finished{failed, 137}` for it. This is intentional: process
 * lifetime is tied to the host process, same as the post-VIBE-178
 * agent SDK runtime.
 */
export function tmuxSessionExists(name: string): Promise<boolean> {
  return Promise.resolve(processHost.has(name));
}

// ---- Internals ------------------------------------------------------

function stepWorkingDir(
  worktreePath: string,
  workingDir: string | undefined,
): string {
  return workingDir
    ? `${worktreePath}/${workingDir.replace(/^\/+/, "")}`
    : worktreePath;
}

async function fileSize(p: string): Promise<number> {
  try {
    const s = await stat(p);
    return s.size;
  } catch {
    return 0;
  }
}
