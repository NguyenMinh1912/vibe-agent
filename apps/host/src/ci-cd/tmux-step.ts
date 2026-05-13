import { execFile } from "node:child_process";
import { readFile, stat, unlink } from "node:fs/promises";
import { promisify } from "node:util";

import type {
  CicdScriptStepInput,
  CicdSshStepInput,
} from "@vibe/host-protocol";

import { HostError } from "../lib/error";
import { shellQuote } from "../lib/shell-quote";
import { tmuxKillSession } from "../tmux";

import { createCicdLogger } from "./log";
import {
  ciCdExitSentinelPath,
  ciCdLogPath,
  ciCdTmuxName,
} from "./paths";
import {
  buildSshCommand,
  writeSshKeyfileIfNeeded,
} from "./ssh-credentials";

const log = createCicdLogger("ci-cd-exec");
const execFileP = promisify(execFile);

/**
 * tmux-based step execution for CI/CD runs.
 *
 * Key invariants preserved from the original `step-executor.ts`:
 *  - `tmux new-session sleep 86400` → `pipe-pane` → `respawn-pane <cmd>`
 *    to dodge the race where a fast-failing script ends before
 *    pipe-pane attaches.
 *  - script body wrapped with `set +e; <user>; echo $? > <exit>;
 *    exit $?` so we can read the exit code from a file once tmux is
 *    gone.
 *  - waitForExit polls every 250ms; if tmux is gone but no sentinel
 *    after 2s grace, return exitCode=137 (kill-9 convention).
 */

export type SpawnStepResult = {
  tmuxSessionName: string;
  logPath: string;
};

/**
 * Launch the step in a new tmux session, with output piped to a log
 * file and an exit-code sentinel written when the script finishes.
 * Caller is responsible for awaiting `waitForExit` to read both back.
 */
export async function spawnStep(input: {
  runId: string;
  stepRunId: string;
  worktreePath: string;
  step: CicdScriptStepInput | CicdSshStepInput;
}): Promise<SpawnStepResult> {
  const { runId, stepRunId, worktreePath, step } = input;
  const name = ciCdTmuxName(runId, stepRunId);
  const logPath = ciCdLogPath(stepRunId);
  const exitFile = ciCdExitSentinelPath(stepRunId);

  // Always clear the exit sentinel + log file first so a re-spawn with
  // the same ids doesn't read stale data from a prior aborted run.
  await unlink(exitFile).catch(() => undefined);
  await unlink(logPath).catch(() => undefined);

  if (step.kind === "script") {
    const cwd = stepWorkingDir(worktreePath, step.workingDir);
    const command = wrapShellWithSentinel(step.script, exitFile, step.env);
    log.info("spawnStep: script", {
      runId,
      stepRunId,
      stepName: step.name,
      cwd,
      tmux: name,
      log: logPath,
    });
    await spawnTmuxAndPipe({ name, cwd, command, log: logPath });
    return { tmuxSessionName: name, logPath };
  }

  // SSH step. Write the credential's key (if any) before spawning the
  // ssh process so the keyfile exists when the shell reads it.
  await writeSshKeyfileIfNeeded(runId, stepRunId, step.credential);
  const remote = buildSshCommand({
    runId,
    stepRunId,
    step,
    credential: step.credential,
  });
  const command = wrapShellWithSentinel(remote, exitFile, {});
  log.info("spawnStep: ssh", {
    runId,
    stepRunId,
    stepName: step.name,
    target: `${step.credential.user}@${step.credential.host}:${step.credential.port}`,
    authType: step.credential.authType,
    tmux: name,
    log: logPath,
  });
  await spawnTmuxAndPipe({ name, cwd: worktreePath, command, log: logPath });
  return { tmuxSessionName: name, logPath };
}

const POLL_MS = 250;
const GRACE_AFTER_TMUX_GONE_MS = 2_000;

export type WaitForExitResult = {
  exitCode: number;
  logOffset: number;
};

/**
 * Poll until the tmux session has exited *and* the sentinel exists
 * (we want pipe-pane to have flushed its trailing output before we
 * report logOffset). If tmux is killed externally with no sentinel,
 * fall back to exitCode=137 after a 2s grace.
 */
export async function waitForExit(
  input: { stepRunId: string; tmuxSessionName: string; logPath: string },
  signal?: AbortSignal,
): Promise<WaitForExitResult> {
  const exitFile = ciCdExitSentinelPath(input.stepRunId);
  log.debug("waitForExit: polling", {
    stepRunId: input.stepRunId,
    tmux: input.tmuxSessionName,
  });
  let tmuxGoneSince: number | null = null;
  for (;;) {
    if (signal?.aborted) {
      const logSize = await fileSize(input.logPath);
      log.info("waitForExit: aborted", {
        stepRunId: input.stepRunId,
        exitCode: 137,
        logBytes: logSize,
      });
      return { exitCode: 137, logOffset: logSize };
    }
    const stillRunning = await tmuxSessionExists(input.tmuxSessionName);
    const sentinel = await readSentinel(exitFile);
    if (!stillRunning && sentinel != null) {
      const logSize = await fileSize(input.logPath);
      log.info("waitForExit: clean exit", {
        stepRunId: input.stepRunId,
        exitCode: sentinel,
        logBytes: logSize,
      });
      return { exitCode: sentinel, logOffset: logSize };
    }
    if (!stillRunning) {
      if (tmuxGoneSince == null) tmuxGoneSince = Date.now();
      if (Date.now() - tmuxGoneSince > GRACE_AFTER_TMUX_GONE_MS) {
        const logSize = await fileSize(input.logPath);
        log.warn("waitForExit: tmux gone without sentinel after grace", {
          stepRunId: input.stepRunId,
          tmux: input.tmuxSessionName,
          graceMs: GRACE_AFTER_TMUX_GONE_MS,
          logBytes: logSize,
        });
        return { exitCode: 137, logOffset: logSize };
      }
    } else {
      tmuxGoneSince = null;
    }
    await sleep(POLL_MS);
  }
}

export async function killStep(tmuxSessionName: string): Promise<void> {
  await tmuxKillSession(tmuxSessionName).catch(() => undefined);
}

export async function tmuxSessionExists(name: string): Promise<boolean> {
  try {
    await execFileP("tmux", ["has-session", "-t", name]);
    return true;
  } catch {
    return false;
  }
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

async function spawnTmuxAndPipe(input: {
  name: string;
  cwd: string;
  command: string;
  log: string;
}): Promise<void> {
  // Start with a holding `sleep` so pipe-pane attaches before the real
  // command runs (avoids the fast-failing-script race that produces
  // "can't find pane"). pipe-pane settings persist across respawn-pane
  // so the actual command's output is captured.
  try {
    await execFileP("tmux", [
      "new-session",
      "-d",
      "-s",
      input.name,
      "-c",
      input.cwd,
      "sleep 86400",
    ]);
  } catch (err) {
    throw tmuxError(err);
  }
  try {
    await execFileP("tmux", [
      "pipe-pane",
      "-o",
      "-t",
      input.name,
      `cat >> ${shellQuote(input.log)}`,
    ]);
    await execFileP("tmux", [
      "respawn-pane",
      "-k",
      "-c",
      input.cwd,
      "-t",
      input.name,
      input.command,
    ]);
  } catch (err) {
    await tmuxKillSession(input.name).catch(() => undefined);
    throw tmuxError(err);
  }
}

async function readSentinel(p: string): Promise<number | null> {
  try {
    const raw = (await readFile(p, "utf8")).trim();
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

async function fileSize(p: string): Promise<number> {
  try {
    const s = await stat(p);
    return s.size;
  } catch {
    return 0;
  }
}

function wrapShellWithSentinel(
  script: string,
  exitFile: string,
  env: Record<string, string> | undefined,
): string {
  const envPrelude = env
    ? Object.entries(env)
        .map(([k, v]) => `export ${k}=${shellQuote(v)}\n`)
        .join("")
    : "";
  // Newlines as statement separators. The user's script comes from a
  // YAML `|` literal and typically ends with a newline; a `;` right
  // after that newline is a shell syntax error.
  const body = `${envPrelude}set +e\n${script}\nSTATUS=$?\necho $STATUS > ${shellQuote(
    exitFile,
  )}\nexit $STATUS`;
  return `sh -c ${shellQuote(body)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function extractStderr(err: unknown): string {
  if (err && typeof err === "object" && "stderr" in err) {
    const s = (err as { stderr?: unknown }).stderr;
    if (typeof s === "string") return s;
    if (s instanceof Buffer) return s.toString("utf8");
  }
  return err instanceof Error ? err.message : String(err);
}

function tmuxError(err: unknown): HostError {
  const code = (err as { code?: string } | null)?.code;
  if (code === "ENOENT") {
    return HostError.unprocessable("tmux is not installed on the server");
  }
  const stderr = extractStderr(err);
  return HostError.unprocessable(`tmux command failed: ${stderr.trim()}`);
}
