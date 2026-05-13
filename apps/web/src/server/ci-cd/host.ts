import "server-only";

import { execFile } from "node:child_process";
import { mkdir, rm, stat, writeFile, readFile, chmod, unlink } from "node:fs/promises";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";
import type { Step } from "@/lib/ci-cd/spec-schema";
import { tmuxKillSession } from "@/server/sessions/tmux";

import {
  ciCdExitSentinelPath,
  ciCdLogPath,
  ciCdRunBranchName,
  ciCdSshKeyDir,
  ciCdSshKeyPath,
  ciCdTmuxName,
  ciCdWorktreePath,
} from "./paths";

const execFileP = promisify(execFile);

// ---- Worktree -----------------------------------------------------------

export async function ensureCiCdWorktree(input: {
  runId: string;
  repoPath: string;
  baseBranch: string;
}): Promise<{ worktreePath: string; runBranch: string }> {
  const { runId, repoPath, baseBranch } = input;
  const worktreePath = ciCdWorktreePath(repoPath, runId);
  const runBranch = ciCdRunBranchName(runId);

  // Best-effort fetch so we branch off something recent. A failed fetch
  // (offline, no remote) shouldn't block local runs.
  await execFileP("git", ["-C", repoPath, "fetch", "origin", baseBranch]).catch(
    (err) => {
      console.warn("[ci-cd] git fetch failed, branching from local ref:", extractStderr(err));
    },
  );

  await execFileP("git", ["-C", repoPath, "worktree", "prune"]).catch(
    () => undefined,
  );

  // Try `origin/<branch>` first, then the local branch as fallback. The
  // -B flag resets any prior `vibe/ci-cd-<runId>` ref so a worktree that
  // got orphaned (e.g. crash before remove) doesn't block re-creation.
  const tryAdd = async (startPoint: string) => {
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
  } catch (firstErr) {
    try {
      await tryAdd(baseBranch);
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
  await execFileP("git", [
    "-C",
    input.repoPath,
    "worktree",
    "remove",
    "--force",
    input.worktreePath,
  ]).catch((err) => {
    const stderr = extractStderr(err);
    if (stderr.includes("not a working tree") || stderr.includes("ENOENT")) return;
    console.warn("[ci-cd] worktree remove failed:", stderr);
  });
  // Best-effort cleanup of any leftover SSH keyfiles for the run.
  await rm(ciCdSshKeyDir(input.runId), { recursive: true, force: true }).catch(
    () => undefined,
  );
}

// ---- Step execution -----------------------------------------------------

export type StartStepResult = { tmuxSessionName: string; logPath: string };

export async function startCiCdStep(input: {
  runId: string;
  stepRunId: string;
  worktreePath: string;
  step: Step;
  resolvedCredential?: {
    host: string;
    port: number;
    user: string;
    authType: "key" | "password";
    secret: string;
  };
}): Promise<StartStepResult> {
  const { runId, stepRunId, worktreePath, step, resolvedCredential } = input;
  const name = ciCdTmuxName(runId, stepRunId);
  const log = ciCdLogPath(stepRunId);
  const exitFile = ciCdExitSentinelPath(stepRunId);

  // Always clear the exit sentinel first so waitCiCdStep won't read a
  // stale value from a prior aborted run with the same ids.
  await unlink(exitFile).catch(() => undefined);
  await unlink(log).catch(() => undefined);

  if (step.type === "script") {
    const cwd = step.workingDir
      ? `${worktreePath}/${step.workingDir.replace(/^\/+/, "")}`
      : worktreePath;
    const command = wrapShellWithSentinel(step.script, exitFile, step.env);
    await spawnTmuxAndPipe({ name, cwd, command, log });
    return { tmuxSessionName: name, logPath: log };
  }

  // step.type === "ssh"
  if (!resolvedCredential) {
    throw ApiError.unprocessable(
      `SSH credential for step "${step.name}" not provided`,
    );
  }
  const remote = buildSshCommand({
    runId,
    stepRunId,
    step,
    credential: resolvedCredential,
  });
  await writeSshKeyfileIfNeeded(runId, stepRunId, resolvedCredential);

  const command = wrapShellWithSentinel(remote, exitFile, {});
  await spawnTmuxAndPipe({ name, cwd: worktreePath, command, log });
  return { tmuxSessionName: name, logPath: log };
}

export async function waitCiCdStep(input: {
  stepRunId: string;
  tmuxSessionName: string;
  logPath: string;
}): Promise<{ exitCode: number; logOffset: number }> {
  const exitFile = ciCdExitSentinelPath(input.stepRunId);

  // Poll until the tmux session has exited AND the sentinel exists.
  // Sentinel-only check isn't enough because we want pipe-pane to have
  // flushed its trailing output before we report logOffset.
  //
  // If tmux is killed externally (OOM, manual `tmux kill-session`,
  // SIGKILL on the shell) the sentinel never lands. Without a grace
  // timeout this loop would spin forever and the orchestrator would
  // never finalise the run — visible to the user as a run permanently
  // stuck at "running". After GRACE_AFTER_TMUX_GONE_MS with no
  // sentinel, treat the step as a crash (exit code 137, the SIGKILL
  // convention) and let the orchestrator move on.
  const POLL_MS = 250;
  const GRACE_AFTER_TMUX_GONE_MS = 2_000;
  let tmuxGoneSince: number | null = null;
  for (;;) {
    const stillRunning = await tmuxSessionExists(input.tmuxSessionName);
    const sentinel = await readSentinel(exitFile);
    if (!stillRunning && sentinel != null) {
      const logSize = await fileSize(input.logPath);
      return { exitCode: sentinel, logOffset: logSize };
    }
    if (!stillRunning) {
      if (tmuxGoneSince == null) tmuxGoneSince = Date.now();
      if (Date.now() - tmuxGoneSince > GRACE_AFTER_TMUX_GONE_MS) {
        const logSize = await fileSize(input.logPath);
        return { exitCode: 137, logOffset: logSize };
      }
    } else {
      tmuxGoneSince = null;
    }
    await sleep(POLL_MS);
  }
}

export async function cancelCiCdStep(input: {
  tmuxSessionName: string;
}): Promise<void> {
  await tmuxKillSession(input.tmuxSessionName).catch(() => undefined);
}

// ---- Finalize -----------------------------------------------------------

export async function finalizeCiCdRun(input: {
  runId: string;
  worktreePath: string;
  workflowName: string;
  allStepsSucceeded: boolean;
}): Promise<{ filesChanged: number; commitSha: string | null }> {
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
  return { filesChanged, commitSha: stdout.trim() };
}

// ---- Streaming ----------------------------------------------------------

// Reuses the same tail-based SSE format as session streams (see
// in-process-stream.ts). Implemented inline to avoid coupling to the
// session-specific pipe-pane assumption.
export function streamCiCdStep(
  _stepRunId: string,
  logPath: string,
  signal: AbortSignal,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      const send = (frame: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(frame));
        } catch {
          close();
        }
      };
      const { spawn } = await import("node:child_process");

      // Wait briefly for the log file to exist; pipe-pane may not have
      // flushed yet on first connect.
      for (let i = 0; i < 20; i++) {
        try {
          await stat(logPath);
          break;
        } catch {
          await sleep(50);
        }
      }

      const tail = spawn("tail", ["-c", "+1", "-f", logPath], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      tail.stdout.on("data", (chunk: Buffer) => {
        send(`data: ${chunk.toString("base64")}\n\n`);
      });
      tail.on("exit", () => close());

      const heartbeat = setInterval(() => send(`: ping\n\n`), 15_000);

      signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
        try {
          tail.kill("SIGTERM");
        } catch {
          // ignore
        }
        close();
      });
    },
  });
}

// ---- Internals ----------------------------------------------------------

async function spawnTmuxAndPipe(input: {
  name: string;
  cwd: string;
  command: string;
  log: string;
}): Promise<void> {
  // Start the session with a holding `sleep` so the pane exists before
  // pipe-pane attaches. Running the real command directly is racy:
  // fast-failing scripts can end the session before pipe-pane attaches,
  // producing "can't find pane". pipe-pane settings persist across
  // respawn-pane, so the actual command's output is captured.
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

async function tmuxSessionExists(name: string): Promise<boolean> {
  try {
    await execFileP("tmux", ["has-session", "-t", name]);
    return true;
  } catch {
    return false;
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
  // Separate statements with newlines, not `;`. The user's script comes
  // from a YAML `|` literal and typically ends with a newline; a `;`
  // right after that newline is a syntax error ("Syntax error: ';'
  // unexpected"), whereas blank lines between statements are valid.
  const body = `${envPrelude}set +e\n${script}\nSTATUS=$?\necho $STATUS > ${shellSingleQuote(exitFile)}\nexit $STATUS`;
  return `sh -c ${shellSingleQuote(body)}`;
}

function buildSshCommand(input: {
  runId: string;
  stepRunId: string;
  step: Extract<Step, { type: "ssh" }>;
  credential: {
    host: string;
    port: number;
    user: string;
    authType: "key" | "password";
    secret: string;
  };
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
  const portArg = ["-p", String(credential.port)];
  const commonArgs = [
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "BatchMode=yes",
    ...portArg,
  ];

  if (credential.authType === "key") {
    const keyPath = ciCdSshKeyPath(input.runId, input.stepRunId);
    return ["ssh", "-i", shellSingleQuote(keyPath), ...commonArgs, target, shellSingleQuote(remoteScript)].join(" ");
  }
  // password auth via sshpass; password fed via env to keep it off argv.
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
  credential: {
    authType: "key" | "password";
    secret: string;
  },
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

function worktreeError(err: unknown): ApiError {
  const stderr = extractStderr(err);
  if (stderr.includes("ENOENT") && stderr.includes("git")) {
    return ApiError.unprocessable("git is not installed on the server");
  }
  return ApiError.unprocessable(`git worktree failed: ${stderr.trim()}`);
}

function tmuxError(err: unknown): ApiError {
  const code = (err as { code?: string } | null)?.code;
  if (code === "ENOENT") {
    return ApiError.unprocessable("tmux is not installed on the server");
  }
  const stderr = extractStderr(err);
  return ApiError.unprocessable(`tmux command failed: ${stderr.trim()}`);
}
