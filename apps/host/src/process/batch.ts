import { spawn, type ChildProcess } from "node:child_process";

import { HostError } from "../lib/error";

import { killProcessTree } from "./kill-tree";
import { createLogSink, type LogSink } from "./log-sink";
import type { ExitInfo, ProcessHandle, StartOptions } from "./types";

/**
 * Batch backend — `child_process.spawn` with `detached: true`. Used
 * for non-interactive surfaces (CI/CD steps). `detached: true` puts
 * the child in its own process group on POSIX so `process.kill(-pid)`
 * cancels the whole subtree.
 */
export function startBatchProcess(opts: StartOptions): {
  handle: ProcessHandle;
  onExit: (cb: (info: ExitInfo) => void) => void;
} {
  if (opts.command == null) {
    throw HostError.badRequest(
      `mode "batch" requires a 'command' on process ${JSON.stringify(opts.name)}`,
    );
  }
  const command = opts.command;
  const sink: LogSink = createLogSink(opts.logPath, {
    truncate: opts.truncateLog !== false,
  });

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...opts.env,
  };

  const child: ChildProcess = spawn("/bin/sh", ["-c", command], {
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

  // stdout + stderr both write into the single-fd sink; interleaving
  // is per-chunk.
  child.stdout?.on("data", (chunk: Buffer) => sink.write(chunk));
  child.stderr?.on("data", (chunk: Buffer) => sink.write(chunk));

  let exitResolved = false;
  let exitInfo: ExitInfo | null = null;
  const exitListeners: Array<(info: ExitInfo) => void> = [];

  const finish = (
    info: ExitInfo,
    resolve: (i: ExitInfo) => void,
  ): void => {
    if (exitResolved) return;
    exitResolved = true;
    exitInfo = info;
    // setImmediate gives any in-flight stdout 'data' events that queued
    // on the same tick a chance to land in the sink before we close it.
    setImmediate(async () => {
      await sink.close();
      resolve(info);
      for (const cb of exitListeners) cb(info);
    });
  };

  const exited = new Promise<ExitInfo>((resolve) => {
    // We've already verified pid != null above, so any 'error' event
    // here is post-spawn (e.g. EIO on the pipe) — surface it as an exit
    // with code 1, not a rejection. The handle's contract says `exited`
    // only rejects on spawn failure.
    child.on("error", () => finish({ code: 1, signal: null }, resolve));
    child.on("exit", (code, signal) =>
      finish({ code, signal }, resolve),
    );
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
