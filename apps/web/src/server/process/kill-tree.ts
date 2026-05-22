import "server-only";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

/**
 * Kill `pid` and every descendant. Replaces the `pgrep -P` walk that
 * `tmux kill-session` used to do for us.
 *
 * Strategy:
 *  1. If `pid` is a process-group leader (we spawn with `detached: true`
 *     so it is), `process.kill(-pid, signal)` delivers `signal` to every
 *     process in the group in one syscall.
 *  2. If that fails (ESRCH = group gone; EPERM = wrong owner —
 *     unlikely since we spawned it), fall back to a recursive
 *     `pgrep -P` walk so we still catch orphans.
 */
export async function killProcessTree(
  pid: number,
  signal: NodeJS.Signals = "SIGKILL",
): Promise<void> {
  try {
    process.kill(-pid, signal);
    return;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return;
    if (code !== "EPERM") {
      console.warn(
        `[process] kill(-${pid}, ${signal}) failed with ${code ?? "unknown"}: ${(err as Error).message}`,
      );
    }
  }
  await killTreeRecursive(pid, signal);
}

async function killTreeRecursive(
  pid: number,
  signal: NodeJS.Signals,
): Promise<void> {
  const children = await listChildren(pid);
  for (const child of children) {
    await killTreeRecursive(child, signal);
  }
  try {
    process.kill(pid, signal);
  } catch {
    // already gone
  }
}

async function listChildren(pid: number): Promise<number[]> {
  try {
    const { stdout } = await execFileP("pgrep", ["-P", String(pid)]);
    return stdout
      .split("\n")
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
  } catch {
    return [];
  }
}
