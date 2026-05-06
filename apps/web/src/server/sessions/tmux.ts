import "server-only";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";

const execFileP = promisify(execFile);

// Terminal-tmux session names are prefixed with the issue key so they're
// easy to identify in `tmux ls`. A short slice of the session UUID keeps
// concurrent sessions for the same issue uniquely named.
export function tmuxName(issueKey: string, sessionId: string): string {
  return `vibe-${issueKey}-${sessionId.slice(0, 8)}`;
}

export function logPath(sessionId: string): string {
  return `/tmp/vibe-${sessionId}.log`;
}

export async function tmuxHasSession(name: string): Promise<boolean> {
  try {
    await execFileP("tmux", ["has-session", "-t", name]);
    return true;
  } catch {
    return false;
  }
}

export async function tmuxNewSession({
  name,
  cwd,
  command,
}: {
  name: string;
  cwd: string;
  command: string;
}): Promise<void> {
  try {
    await execFileP("tmux", [
      "new-session",
      "-d",
      "-s",
      name,
      "-c",
      cwd,
      command,
    ]);
  } catch (err) {
    throw tmuxError(err);
  }
}

export async function tmuxKillSession(name: string): Promise<void> {
  // tmux kill-session only sends SIGHUP to the pane processes, which the
  // headless `claude` Node CLI ignores — so cancelling a run would leave
  // the agent (and its tool subprocesses) running until they finished
  // naturally. Walk the pane's child tree and SIGKILL every descendant
  // first; then drop the tmux session for cleanup.
  const panePids = await listPanePidsForSession(name);
  for (const pid of panePids) {
    await killProcessTree(pid);
  }
  try {
    await execFileP("tmux", ["kill-session", "-t", name]);
  } catch {
    // Idempotent — silently ignore if it's already gone.
  }
}

async function listPanePidsForSession(name: string): Promise<number[]> {
  try {
    const { stdout } = await execFileP("tmux", [
      "list-panes",
      "-s",
      "-t",
      name,
      "-F",
      "#{pane_pid}",
    ]);
    return stdout
      .split("\n")
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
  } catch {
    // Session missing or tmux unavailable — caller falls back to no-op.
    return [];
  }
}

async function killProcessTree(pid: number): Promise<void> {
  // Recurse into descendants before killing the parent so `pgrep -P`
  // can still see them; once the parent exits its children re-parent
  // to init and disappear from `-P` queries.
  let children: number[] = [];
  try {
    const { stdout } = await execFileP("pgrep", ["-P", String(pid)]);
    children = stdout
      .split("\n")
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
  } catch {
    // pgrep exits 1 when no matches — treat as "no children".
  }
  for (const child of children) {
    await killProcessTree(child);
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Already gone — nothing to do.
  }
}

export async function tmuxSendKeysLiteral(
  name: string,
  data: string,
): Promise<void> {
  try {
    await execFileP("tmux", ["send-keys", "-t", name, "-l", "--", data]);
  } catch (err) {
    throw tmuxError(err);
  }
}

export async function tmuxSendKeyRaw(
  name: string,
  key: string,
): Promise<void> {
  try {
    await execFileP("tmux", ["send-keys", "-t", name, "--", key]);
  } catch (err) {
    throw tmuxError(err);
  }
}

export async function tmuxPipePane(
  name: string,
  outputPath: string,
): Promise<void> {
  // tmux's pipe-pane shell-command argument is itself shelled out by tmux,
  // so it accepts a single string. We pass the literal command; outputPath
  // is built from a server-controlled uuid (see logPath()), never user input.
  try {
    await execFileP("tmux", [
      "pipe-pane",
      "-o",
      "-t",
      name,
      `cat >> ${outputPath}`,
    ]);
  } catch (err) {
    throw tmuxError(err);
  }
}

export async function tmuxBootstrap({
  name,
  cwd,
  command,
  initialPrompt,
  outputPath,
  pipeDelayMs = 0,
}: {
  name: string;
  cwd: string;
  command: string;
  initialPrompt: string;
  outputPath: string;
  pipeDelayMs?: number;
}): Promise<void> {
  await tmuxNewSession({ name, cwd, command });
  // Wait before enabling pipe-pane so that shell/tool initialization
  // sequences are not captured in the log and replayed as garbage text.
  if (pipeDelayMs > 0) {
    await new Promise((r) => setTimeout(r, pipeDelayMs));
  }
  await tmuxPipePane(name, outputPath);
  // Give the spawned CLI a moment to render its prompt before we type.
  const remainingWait = Math.max(0, 800 - pipeDelayMs);
  if (remainingWait > 0) {
    await new Promise((r) => setTimeout(r, remainingWait));
  }
  if (initialPrompt.trim().length > 0) {
    await tmuxSendKeysLiteral(name, initialPrompt);
    await tmuxSendKeyRaw(name, "Enter");
  }
}

function tmuxError(err: unknown): ApiError {
  const code = (err as { code?: string } | null)?.code;
  if (code === "ENOENT") {
    return ApiError.unprocessable("tmux is not installed on the server");
  }
  const stderr =
    (err as { stderr?: unknown } | null)?.stderr ??
    (err instanceof Error ? err.message : String(err));
  const text =
    typeof stderr === "string"
      ? stderr
      : stderr instanceof Buffer
        ? stderr.toString("utf8")
        : String(stderr);
  return ApiError.unprocessable(`tmux command failed: ${text.trim()}`);
}
