import { execFile, type ExecFileException } from "node:child_process";
import { promisify } from "node:util";

import { HostError } from "./error";

const execFileP = promisify(execFile);

/**
 * Shared `execFile` wrapper. Centralises three concerns that each call
 * site used to handle by hand:
 *   1. A consistent buffer ceiling. Per-call overrides cover the rare
 *      sites (git diff on a huge worktree) that legitimately need more.
 *   2. stderr extraction — `extractStderr(err)` returned `err.message`
 *      when stderr wasn't a string, which masked the real failure.
 *   3. ENOENT → `HostError.unprocessable("<bin> is not installed …")`.
 *      Every shell-out site used to repeat this check inline.
 */

/** 8 MB. Comfortable default for `git status`, `gh pr create`, tmux RPCs. */
export const DEFAULT_MAX_BUFFER = 8 * 1024 * 1024;
/** 16 MB. Sized for `git ls-files` on large monorepos. */
export const LARGE_MAX_BUFFER = 16 * 1024 * 1024;
/** 64 MB. Sized for a full `git diff` on a long-lived worktree. */
export const HUGE_MAX_BUFFER = 64 * 1024 * 1024;

export type RunCommandOptions = {
  cwd?: string;
  maxBuffer?: number;
};

export type RunCommandResult = {
  stdout: string;
  stderr: string;
};

/**
 * Run a binary with arguments. Returns stdout/stderr as strings.
 * Throws the underlying `ExecFileException` on non-zero exit so the
 * caller can decide whether the stderr is recoverable.
 */
export async function runCommand(
  bin: string,
  args: readonly string[],
  options: RunCommandOptions = {},
): Promise<RunCommandResult> {
  const { stdout, stderr } = await execFileP(bin, args as string[], {
    encoding: "utf8",
    maxBuffer: options.maxBuffer ?? DEFAULT_MAX_BUFFER,
    cwd: options.cwd,
  });
  return { stdout, stderr };
}

/**
 * Pull stderr off a thrown `ExecFileException`. Falls back to `err.message`
 * only when there really is no stderr to surface.
 */
export function extractStderr(err: unknown): string {
  if (err && typeof err === "object" && "stderr" in err) {
    const raw = (err as { stderr?: unknown }).stderr;
    if (typeof raw === "string") return raw;
    if (raw instanceof Buffer) return raw.toString("utf8");
  }
  return err instanceof Error ? err.message : String(err);
}

/** Convenience: stderr already trimmed. */
export function extractStderrTrimmed(err: unknown): string {
  return extractStderr(err).trim();
}

/** True when the `execFile` failure is `ENOENT` (binary missing on PATH). */
export function isMissingBinary(err: unknown): boolean {
  const code = (err as ExecFileException | null)?.code;
  return code === "ENOENT";
}

/**
 * Turn an `execFile` error into a typed `HostError`. `binary` is reported
 * in the "not installed" message when ENOENT is detected.
 *
 * @param prefix human-readable lead-in, e.g. `"git diff failed"`.
 */
export function shellError(
  err: unknown,
  binary: string,
  prefix: string,
): HostError {
  if (isMissingBinary(err)) {
    return HostError.unprocessable(`${binary} is not installed on the server`);
  }
  return HostError.unprocessable(`${prefix}: ${extractStderrTrimmed(err)}`);
}
