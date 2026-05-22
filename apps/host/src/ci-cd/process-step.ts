import { stat } from "node:fs/promises";

import type {
  CicdScriptStepInput,
  CicdSshStepInput,
} from "@vibe/host-protocol";

import { processHost } from "../process";

import { createCicdLogger } from "./log";
import { ciCdLogPath, ciCdProcessName } from "./paths";
import {
  buildSshCommand,
  writeSshKeyfileIfNeeded,
} from "./ssh-credentials";

const log = createCicdLogger("ci-cd-exec");

/**
 * ProcessHost-backed step execution for CI/CD runs. Each step spawns
 * under the batch backend; exit codes come from `handle.exited`.
 */

export type SpawnStepResult = {
  /**
   * Stable identifier the run-controller stores on the step row and
   * later passes to `waitForExit` / `killStep`. Shape:
   * `vibe-ci-<short>-<short>` per `ciCdProcessName()`.
   */
  processName: string;
  logPath: string;
};

export async function spawnStep(input: {
  runId: string;
  stepRunId: string;
  worktreePath: string;
  step: CicdScriptStepInput | CicdSshStepInput;
}): Promise<SpawnStepResult> {
  const { runId, stepRunId, worktreePath, step } = input;
  const name = ciCdProcessName(runId, stepRunId);
  const logPath = ciCdLogPath(stepRunId);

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
    return { processName: name, logPath };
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
  return { processName: name, logPath };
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
  input: { stepRunId: string; processName: string; logPath: string },
  signal?: AbortSignal,
): Promise<WaitForExitResult> {
  log.debug("waitForExit: waiting", {
    stepRunId: input.stepRunId,
    name: input.processName,
  });
  const handle = processHost.get(input.processName);
  if (!handle) {
    const logOffset = await fileSize(input.logPath);
    log.warn("waitForExit: process not in registry", {
      stepRunId: input.stepRunId,
      name: input.processName,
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
  // didn't trigger. Treat any signal-death as 137.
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
export async function killStep(processName: string): Promise<void> {
  const handle = processHost.get(processName);
  if (!handle) return;
  await handle.kill("SIGKILL").catch(() => undefined);
}

/**
 * "Is this step still running?" Async for parity with the prior
 * signature; the underlying lookup is a synchronous map read.
 *
 * After a host restart the registry is empty, so this returns false
 * for every previously-running step — the reconciler then synthesises
 * a `step_finished{failed, 137}` for it. Process lifetime is tied to
 * the host process.
 */
export function stepProcessExists(name: string): Promise<boolean> {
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
