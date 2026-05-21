import "server-only";

import { execFile } from "node:child_process";
import {
  chmod,
  mkdir,
  rm,
  stat,
  truncate,
  writeFile,
} from "node:fs/promises";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";
import type { Step } from "@/lib/ci-cd/spec-schema";
import { processHost } from "@/server/process";

import {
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
//
// In-process counterpart to apps/host/src/ci-cd/process-step.ts.
// Migrated off tmux in VIBE-188 phase 7: spawns each step under the
// web ProcessHost's batch backend, drops the sleep+respawn+sentinel
// dance the tmux version needed to work around its pipe-pane race.
//
// Public type kept as `tmuxSessionName` because the CI/CD lifecycle
// events (step_started.tmuxSessionName) and `cicd_step_runs.tmux_session_name`
// column on the web DB still use the legacy field name. Renaming the
// wire / DB is a separate cleanup; the value stored here is now a
// ProcessHost handle name, not a tmux session.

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

  // Truncate any stale log left by a previous owner so the tail
  // consumer doesn't replay output from an aborted run with the same
  // ids.
  await truncate(log).catch(() => undefined);

  if (step.type === "script") {
    const cwd = step.workingDir
      ? `${worktreePath}/${step.workingDir.replace(/^\/+/, "")}`
      : worktreePath;
    await processHost.start({
      name,
      cwd,
      command: step.script,
      env: step.env,
      logPath: log,
      mode: "batch",
    });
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

  await processHost.start({
    name,
    cwd: worktreePath,
    command: remote,
    logPath: log,
    mode: "batch",
  });
  return { tmuxSessionName: name, logPath: log };
}

export async function waitCiCdStep(input: {
  stepRunId: string;
  tmuxSessionName: string;
  logPath: string;
}): Promise<{ exitCode: number; logOffset: number }> {
  const handle = processHost.get(input.tmuxSessionName);
  if (!handle) {
    // Process gone — web restart since spawn. Synthesise a kill-by-9
    // exit so the orchestrator finalises the run.
    const logSize = await fileSize(input.logPath);
    return { exitCode: 137, logOffset: logSize };
  }
  const info = await handle.exited;
  const logSize = await fileSize(input.logPath);
  // `code === null` means the process died by signal; treat as 137 for
  // parity with the old tmux path's "tmux gone without sentinel" branch.
  const exitCode = info.code ?? 137;
  return { exitCode, logOffset: logSize };
}

export async function cancelCiCdStep(input: {
  tmuxSessionName: string;
}): Promise<void> {
  const handle = processHost.get(input.tmuxSessionName);
  if (!handle) return;
  await handle.kill("SIGKILL").catch(() => undefined);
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

// Same SSE wire format as session streams: `data: <base64>\n\n` per
// chunk + 15s `: ping\n\n` heartbeats. Post-VIBE-188 the log file is
// guaranteed to exist by the time `processHost.start` returns, so
// there's no first-connect race to wait around for — but we keep a
// brief stat-retry loop because finished CI/CD steps can be streamed
// long after the process is gone and the log file might have been
// rotated/removed between checks.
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

async function fileSize(p: string): Promise<number> {
  try {
    const s = await stat(p);
    return s.size;
  } catch {
    return 0;
  }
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
