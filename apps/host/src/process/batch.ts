import { spawn, type ChildProcess } from "node:child_process";

import { HostError } from "../lib/error";

import { killProcessTree } from "./kill-tree";
import { createLogSink, type LogSink } from "./log-sink";
import type { ExitInfo, ProcessHandle, StartOptions } from "./types";

/**
 * Batch backend — `child_process.spawn` with `detached: true`. Used for
 * non-interactive surfaces (CI/CD steps, project preview commands).
 * No PTY, no TTY semantics: stdout/stderr appended to the log file as
 * raw bytes.
 *
 * `detached: true` puts the child in its own process group on POSIX
 * (via setsid), which is what makes `process.kill(-pid)` cancel the
 * whole subtree cleanly. The shell command runs under `/bin/sh -c` to
 * match the tmux contract (which also shelled the command).
 */
export function startBatchProcess(opts: StartOptions): {
  handle: ProcessHandle;
  onExit: (cb: (info: ExitInfo) => void) => void;
} {
  const sink: LogSink = createLogSink(opts.logPath);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...opts.env,
  };

  const child: ChildProcess = spawn("/bin/sh", ["-c", opts.command], {
    cwd: opts.cwd,
    env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (child.pid == null) {
    // spawn didn't fail synchronously but couldn't assign a pid; treat
    // as an unprocessable error so callers get a clean message rather
    // than a NaN handle.
    void sink.close();
    throw HostError.unprocessable(
      `failed to spawn process ${JSON.stringify(opts.name)} — no pid assigned`,
    );
  }
  const pid = child.pid;

  // Pipe stdout + stderr into the same log file. Both streams write to
  // the sink directly; createWriteStream serialises by virtue of being
  // a single fd in append mode, so interleaving is per-chunk and
  // matches what tmux's pipe-pane gave us.
  child.stdout?.on("data", (chunk: Buffer) => sink.write(chunk));
  child.stderr?.on("data", (chunk: Buffer) => sink.write(chunk));

  let exitResolved = false;
  let exitInfo: ExitInfo | null = null;
  const exitListeners: Array<(info: ExitInfo) => void> = [];

  const exited = new Promise<ExitInfo>((resolve, reject) => {
    child.on("error", (err) => {
      if (exitResolved) return;
      // 'error' fires for ENOENT-style spawn failures. We've already
      // assigned pid above, so by definition we're past the initial
      // spawn; treat any error here as an exit with code 1 *and* also
      // reject so callers awaiting `exited` see the failure.
      exitResolved = true;
      void sink.close();
      reject(err);
    });
    child.on("exit", (code, signal) => {
      if (exitResolved) return;
      exitResolved = true;
      const info: ExitInfo = {
        code: code,
        signal: signal,
      };
      exitInfo = info;
      // Wait for the log sink to drain to disk *before* resolving so
      // callers awaiting `exited` can read the file with confidence.
      // The setImmediate gives any in-flight stdout 'data' events that
      // queued on the same tick a chance to land in the sink first.
      setImmediate(async () => {
        await sink.close();
        resolve(info);
        for (const cb of exitListeners) cb(info);
      });
    });
  });

  const handle: ProcessHandle = {
    name: opts.name,
    pid,
    mode: "batch",
    exited,
    write() {
      throw HostError.badRequest(
        `cannot write to batch process ${JSON.stringify(opts.name)} — stdin is not piped`,
      );
    },
    resize() {
      // No PTY. Tmux clients sent resize events that tmux mostly
      // ignored anyway (rendered at 80x24); preserve that no-op.
    },
    async kill(signal: NodeJS.Signals = "SIGKILL") {
      if (exitResolved) return;
      await killProcessTree(pid, signal);
      await exited.catch(() => undefined);
    },
  };

  return {
    handle,
    onExit(cb) {
      if (exitInfo) {
        cb(exitInfo);
        return;
      }
      exitListeners.push(cb);
    },
  };
}
