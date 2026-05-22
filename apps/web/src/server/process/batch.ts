import "server-only";

import { spawn, type ChildProcess } from "node:child_process";

import { ApiError } from "@/lib/api";

import { killProcessTree } from "./kill-tree";
import { createLogSink, type LogSink } from "./log-sink";
import type { ExitInfo, ProcessHandle, StartOptions } from "./types";

/**
 * Batch backend — `child_process.spawn` with `detached: true`. Used for
 * one-shot scripts (CI/CD-shaped surfaces if they're ever wired into
 * web's in-process path).
 *
 * `detached: true` puts the child in its own process group on POSIX,
 * which is what makes `process.kill(-pid)` cancel the whole subtree.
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
    void sink.close();
    throw ApiError.unprocessable(
      `failed to spawn process ${JSON.stringify(opts.name)} — no pid assigned`,
    );
  }
  const pid = child.pid;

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
    setImmediate(async () => {
      await sink.close();
      resolve(info);
      for (const cb of exitListeners) cb(info);
    });
  };

  const exited = new Promise<ExitInfo>((resolve) => {
    // Any 'error' here is post-spawn (pid is already assigned). Surface
    // as exit code 1, not rejection — the handle contract says `exited`
    // only rejects on spawn failure.
    child.on("error", () => finish({ code: 1, signal: null }, resolve));
    child.on("exit", (code, signal) => finish({ code, signal }, resolve));
  });

  const handle: ProcessHandle = {
    name: opts.name,
    pid,
    mode: "batch",
    exited,
    write() {
      throw ApiError.badRequest(
        `cannot write to batch process ${JSON.stringify(opts.name)} — stdin is not piped`,
      );
    },
    resize() {
      // no PTY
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
