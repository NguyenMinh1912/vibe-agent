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
  try {
    await execFileP("tmux", ["kill-session", "-t", name]);
  } catch {
    // Idempotent — silently ignore if it's already gone.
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
}: {
  name: string;
  cwd: string;
  command: string;
  initialPrompt: string;
  outputPath: string;
}): Promise<void> {
  await tmuxNewSession({ name, cwd, command });
  await tmuxPipePane(name, outputPath);
  // Give the spawned CLI a moment to render its prompt before we type.
  await new Promise((r) => setTimeout(r, 800));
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
