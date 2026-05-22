import { runCommand } from "../lib/shell";

/**
 * Kill `pid` and every descendant. Replaces the `pgrep -P` walk that
 * `tmux kill-session` used to do for us.
 *
 * Strategy:
 *  1. If `pid` is a process-group leader (we spawn with `detached: true`
 *     so it is), `process.kill(-pid, signal)` delivers `signal` to every
 *     process in the group. One syscall, no race with new forks.
 *  2. If that fails (ESRCH = group gone; EPERM = wrong owner — unlikely
 *     since we spawned it), fall back to a recursive `pgrep -P` walk
 *     so we still catch orphans.
 */
export async function killProcessTree(
  pid: number,
  signal: NodeJS.Signals = "SIGKILL",
): Promise<void> {
  try {
    // Negative pid → send to process group.
    process.kill(-pid, signal);
    return;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return; // already gone
    if (code !== "EPERM") {
      // Anything other than ESRCH/EPERM is unexpected (e.g. EINVAL for
      // a bad signal). Log it so the recursive fallback doesn't quietly
      // mask the real problem.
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
  // Collect children *before* killing the parent so they're still
  // reachable via `pgrep -P`. After the parent exits they reparent to
  // init and disappear from this query.
  const children = await listChildren(pid);
  for (const child of children) {
    await killTreeRecursive(child, signal);
  }
  try {
    process.kill(pid, signal);
  } catch {
    // Already gone — nothing to do.
  }
}

async function listChildren(pid: number): Promise<number[]> {
  try {
    const { stdout } = await runCommand("pgrep", ["-P", String(pid)]);
    return stdout
      .split("\n")
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
  } catch {
    // pgrep exits 1 when there are no matches.
    return [];
  }
}
