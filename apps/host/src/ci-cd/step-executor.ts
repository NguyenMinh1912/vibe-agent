import { execFile } from "node:child_process";
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { promisify } from "node:util";

import type {
  CicdScriptStepInput,
  CicdSshCredentialInput,
  CicdSshStepInput,
} from "@vibe/host-protocol";

import { HostError } from "../lib/error";
import { tmuxKillSession } from "../tmux";

import { createCicdLogger } from "./log";
import {
  CI_CD_KEYS_ROOT,
  ciCdExitSentinelPath,
  ciCdLogPath,
  ciCdRunBranchName,
  ciCdSshKeyDir,
  ciCdSshKeyPath,
  ciCdTmuxName,
  ciCdWorktreePath,
} from "./paths";

const log = createCicdLogger("ci-cd-exec");

/**
 * Mechanical port of `apps/web/src/server/ci-cd/host.ts`. The script /
 * SSH / tmux semantics are unchanged — only the import sites move.
 * Web's old in-process module stays alive behind the feature flag in
 * H4, and is deleted in H5.
 *
 * Key invariants preserved:
 *  - `tmux new-session sleep 86400` → `pipe-pane` → `respawn-pane <cmd>`
 *    to dodge the race where a fast-failing script ends before
 *    pipe-pane attaches.
 *  - script body wrapped with `set +e; <user>; echo $? > <exit>;
 *    exit $?` so we can read the exit code from a file once tmux is
 *    gone.
 *  - SSH key tempfiles live under `/tmp/vibe-ci-keys/<runId>/` with
 *    mode 0600; per-step `<stepRunId>.key`.
 *  - waitForExit polls every 250ms; if tmux is gone but no sentinel
 *    after 2s grace, return exitCode=137 (kill-9 convention).
 */

const execFileP = promisify(execFile);

// ---- Worktree -------------------------------------------------------

export type EnsureWorktreeInput = {
  runId: string;
  repoPath: string;
  baseBranch: string;
};

export type EnsureWorktreeResult = {
  worktreePath: string;
  runBranch: string;
};

export async function ensureCiCdWorktree(
  input: EnsureWorktreeInput,
): Promise<EnsureWorktreeResult> {
  const { runId, repoPath, baseBranch } = input;
  const worktreePath = ciCdWorktreePath(repoPath, runId);
  const runBranch = ciCdRunBranchName(runId);

  log.info("ensureCiCdWorktree: starting", {
    runId,
    repoPath,
    baseBranch,
    worktreePath,
    runBranch,
  });

  // Best-effort fetch so we branch off something recent. A failed fetch
  // (offline, no remote) shouldn't block local runs.
  await execFileP("git", ["-C", repoPath, "fetch", "origin", baseBranch]).catch(
    (err) => {
      log.warn("git fetch failed, branching from local ref", {
        runId,
        baseBranch,
        stderr: extractStderr(err),
      });
    },
  );

  await execFileP("git", ["-C", repoPath, "worktree", "prune"]).catch(
    () => undefined,
  );

  const tryAdd = async (startPoint: string): Promise<void> => {
    await execFileP("git", [
      "-C",
      repoPath,
      "worktree",
      "add",
      "-B",
      runBranch,
      worktreePath,
      startPoint,
    ]);
  };

  try {
    await tryAdd(`origin/${baseBranch}`);
    log.info("ensureCiCdWorktree: added from origin", {
      runId,
      startPoint: `origin/${baseBranch}`,
    });
  } catch (firstErr) {
    log.warn("ensureCiCdWorktree: origin add failed, trying local ref", {
      runId,
      stderr: extractStderr(firstErr),
    });
    try {
      await tryAdd(baseBranch);
      log.info("ensureCiCdWorktree: added from local ref", {
        runId,
        startPoint: baseBranch,
      });
    } catch {
      throw worktreeError(firstErr);
    }
  }

  return { worktreePath, runBranch };
}

export async function removeCiCdWorktree(input: {
  runId: string;
  repoPath: string;
  worktreePath: string;
}): Promise<void> {
  log.info("removeCiCdWorktree", {
    runId: input.runId,
    worktreePath: input.worktreePath,
  });
  await execFileP("git", [
    "-C",
    input.repoPath,
    "worktree",
    "remove",
    "--force",
    input.worktreePath,
  ]).catch((err) => {
    const stderr = extractStderr(err);
    if (stderr.includes("not a working tree") || stderr.includes("ENOENT")) {
      return;
    }
    log.warn("worktree remove failed", { runId: input.runId, stderr });
  });
  await rm(ciCdSshKeyDir(input.runId), { recursive: true, force: true }).catch(
    () => undefined,
  );
}

// ---- Step execution -------------------------------------------------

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

// ---- Auto-commit on success ----------------------------------------

export type FinalizeRunInput = {
  runId: string;
  worktreePath: string;
  workflowName: string;
  allStepsSucceeded: boolean;
};

export type FinalizeRunResult = {
  filesChanged: number;
  commitSha: string | null;
};

export async function finalizeRun(
  input: FinalizeRunInput,
): Promise<FinalizeRunResult> {
  log.info("finalizeRun: checking for changes", {
    runId: input.runId,
    worktreePath: input.worktreePath,
    allStepsSucceeded: input.allStepsSucceeded,
  });
  const status = await execFileP("git", [
    "-C",
    input.worktreePath,
    "status",
    "--porcelain",
  ]);
  const dirtyLines = status.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const filesChanged = dirtyLines.length;

  if (filesChanged === 0) {
    log.info("finalizeRun: no changes to commit", { runId: input.runId });
    return { filesChanged, commitSha: null };
  }

  await execFileP("git", ["-C", input.worktreePath, "add", "-A"]);
  const shortRunId = input.runId.slice(0, 8);
  const statusSuffix = input.allStepsSucceeded ? "" : " (failed)";
  const message = `ci(${input.workflowName}): run ${shortRunId}${statusSuffix}`;
  await execFileP("git", [
    "-C",
    input.worktreePath,
    "-c",
    "user.name=vibe-ci",
    "-c",
    "user.email=ci@vibe.local",
    "commit",
    "-m",
    message,
  ]);
  const { stdout } = await execFileP("git", [
    "-C",
    input.worktreePath,
    "rev-parse",
    "HEAD",
  ]);
  const commitSha = stdout.trim();
  log.info("finalizeRun: committed changes", {
    runId: input.runId,
    filesChanged,
    commitSha,
  });
  return { filesChanged, commitSha };
}

// ---- Credential cleanup --------------------------------------------

/**
 * Remove `/tmp/vibe-ci-keys/<runId>` recursively. Called on run
 * finalize *and* by the reconciler's startup sweep for orphan dirs.
 */
export async function removeCredentialTempfiles(runId: string): Promise<void> {
  await rm(ciCdSshKeyDir(runId), { recursive: true, force: true }).catch(
    () => undefined,
  );
}

/**
 * Drop any `/tmp/vibe-ci-keys/<runId>` directory whose runId is not in
 * `activeRunIds`. Runs once on boot from the reconciler so a crash
 * mid-run doesn't leave a key file lying around indefinitely.
 */
export async function sweepCredentialTempfiles(
  activeRunIds: Set<string>,
): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(CI_CD_KEYS_ROOT);
  } catch {
    return; // dir doesn't exist yet — nothing to sweep
  }
  await Promise.all(
    entries.map(async (entry) => {
      if (activeRunIds.has(entry)) return;
      await rm(`${CI_CD_KEYS_ROOT}/${entry}`, {
        recursive: true,
        force: true,
      }).catch(() => undefined);
    }),
  );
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
      `cat >> ${input.log}`,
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
        .map(([k, v]) => `export ${k}=${shellSingleQuote(v)}\n`)
        .join("")
    : "";
  // Newlines as statement separators. The user's script comes from a
  // YAML `|` literal and typically ends with a newline; a `;` right
  // after that newline is a shell syntax error.
  const body = `${envPrelude}set +e\n${script}\nSTATUS=$?\necho $STATUS > ${shellSingleQuote(
    exitFile,
  )}\nexit $STATUS`;
  return `sh -c ${shellSingleQuote(body)}`;
}

function buildSshCommand(input: {
  runId: string;
  stepRunId: string;
  step: CicdSshStepInput;
  credential: CicdSshCredentialInput;
}): string {
  const { step, credential } = input;
  const remoteEnvPrelude = step.env
    ? Object.entries(step.env)
        .map(([k, v]) => `export ${k}=${shellSingleQuote(v)}; `)
        .join("")
    : "";
  const cdPrelude = step.workingDir
    ? `cd ${shellSingleQuote(step.workingDir)}; `
    : "";
  const remoteScript = `${remoteEnvPrelude}${cdPrelude}${step.script}`;

  const target = `${credential.user}@${credential.host}`;
  const commonArgs = [
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "BatchMode=yes",
    "-p",
    String(credential.port),
  ];

  if (credential.authType === "key") {
    const keyPath = ciCdSshKeyPath(input.runId, input.stepRunId);
    return [
      "ssh",
      "-i",
      shellSingleQuote(keyPath),
      ...commonArgs,
      target,
      shellSingleQuote(remoteScript),
    ].join(" ");
  }
  // Password auth via sshpass; password fed via env to keep it off
  // argv (so `ps` listings don't reveal it).
  return [
    `SSHPASS=${shellSingleQuote(credential.secret)}`,
    "sshpass",
    "-e",
    "ssh",
    ...commonArgs,
    target,
    shellSingleQuote(remoteScript),
  ].join(" ");
}

async function writeSshKeyfileIfNeeded(
  runId: string,
  stepRunId: string,
  credential: CicdSshCredentialInput,
): Promise<void> {
  if (credential.authType !== "key") return;
  const dir = ciCdSshKeyDir(runId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const keyPath = ciCdSshKeyPath(runId, stepRunId);
  await writeFile(keyPath, credential.secret, { mode: 0o600 });
  await chmod(keyPath, 0o600);
}

function shellSingleQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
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

function worktreeError(err: unknown): HostError {
  const stderr = extractStderr(err);
  if (stderr.includes("ENOENT") && stderr.includes("git")) {
    return HostError.unprocessable("git is not installed on the server");
  }
  return HostError.unprocessable(`git worktree failed: ${stderr.trim()}`);
}

function tmuxError(err: unknown): HostError {
  const code = (err as { code?: string } | null)?.code;
  if (code === "ENOENT") {
    return HostError.unprocessable("tmux is not installed on the server");
  }
  const stderr = extractStderr(err);
  return HostError.unprocessable(`tmux command failed: ${stderr.trim()}`);
}
