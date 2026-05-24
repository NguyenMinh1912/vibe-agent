import { stat } from "node:fs/promises";

import type { CicdStepInput } from "@vibe/host-protocol";

import { processHost } from "../process";

import { createCicdLogger } from "./log";
import { getStep } from "./steps/registry";
import type { StepStartInput, StepStartOutput } from "./steps/types";

const log = createCicdLogger("ci-cd-exec");

/**
 * ProcessHost-backed step lifecycle for CI/CD runs.
 *
 * `spawnStep` is the dispatch boundary — it delegates the kind-specific
 * spawn logic to the registered `StepStrategy` in `./steps/`. `waitForExit`
 * and `killStep` operate purely on `processName` (the ProcessHost handle
 * id) and are therefore strategy-agnostic — non-process strategies that
 * land later (http, agent, condition) will register a synthetic handle
 * with ProcessHost from inside `start()` so the same wait/kill plumbing
 * keeps working without leaking strategy details into the controller.
 */

export type SpawnStepResult = StepStartOutput;

export async function spawnStep(input: {
  runId: string;
  stepRunId: string;
  worktreePath: string;
  step: CicdStepInput;
  /** 1-based attempt index; the retry wrapper passes ≥ 2 for retries. */
  attempt?: number;
}): Promise<SpawnStepResult> {
  const strategy = getStep(input.step.kind);
  // The discriminant on `input.step.kind` matches the strategy's `kind`,
  // so `step` is the right narrowed type for this strategy. The cast is
  // safe because the registry only ever returns the strategy whose
  // declared kind equals the input's kind.
  return strategy.start(input as StepStartInput);
}

export type WaitForExitResult = {
  exitCode: number;
  logOffset: number;
  /**
   * Structured payload an in-process strategy returned (agent, http,
   * future condition). Forwarded to the `step_finished` event so
   * downstream condition steps and the UI can read it. Always
   * undefined for batch/pty strategies.
   */
  output?: Record<string, unknown>;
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
    hasOutput: result.output != null,
  });
  return { exitCode, logOffset, output: result.output };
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

async function fileSize(p: string): Promise<number> {
  try {
    const s = await stat(p);
    return s.size;
  } catch {
    return 0;
  }
}
