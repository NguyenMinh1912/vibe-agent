import "server-only";

import { spawn as ptySpawn, type IPty } from "@homebridge/node-pty-prebuilt-multiarch";

import { killProcessTree } from "./kill-tree";
import { createLogSink, type LogSink } from "./log-sink";
import { createScreenMirror } from "./screen-mirror";
import type { ExitInfo, ProcessHandle, StartOptions } from "./types";

/**
 * PTY backend — used for global terminals, project preview, and (in
 * phase 5) session shells. Anything that needs line editing, ANSI,
 * alt-screen, or 256-color rendering goes here.
 *
 * Wire order matters: open the log sink *before* spawning so the very
 * first byte of output is captured. node-pty itself calls setsid()
 * so the shell is its own process-group leader, which is what makes
 * `process.kill(-pid)` cancel the entire subtree.
 */
export function startPtyProcess(opts: StartOptions): {
  handle: ProcessHandle;
  onExit: (cb: (info: ExitInfo) => void) => void;
} {
  const sink: LogSink = createLogSink(opts.logPath);

  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    ...(opts.env ?? {}),
  };

  const cols = opts.cols ?? 80;
  const rows = opts.rows ?? 24;
  const pty: IPty = ptySpawn("/bin/sh", ["-c", opts.command], {
    name: "xterm-256color",
    cols,
    rows,
    cwd: opts.cwd,
    env,
  });

  // Mirror the PTY's screen so (re)connecting clients get a coherent
  // snapshot of the current frame instead of a replay of the whole byte
  // log. The log sink is unchanged — transcript / CI-CD / debugging
  // still read the file.
  const mirror = createScreenMirror(cols, rows);

  let exitResolved = false;
  let exitInfo: ExitInfo | null = null;
  const exitListeners: Array<(info: ExitInfo) => void> = [];

  pty.onData((data) => {
    sink.write(data);
    mirror.write(data);
  });

  const exited = new Promise<ExitInfo>((resolve) => {
    pty.onExit(({ exitCode, signal }) => {
      if (exitResolved) return;
      exitResolved = true;
      const info: ExitInfo = {
        code: exitCode,
        signal: toSignalName(signal),
      };
      exitInfo = info;
      // Wait for the log sink to drain to disk before resolving so
      // callers awaiting `exited` can read the file with confidence.
      setImmediate(async () => {
        await sink.close();
        mirror.dispose();
        resolve(info);
        for (const cb of exitListeners) cb(info);
      });
    });
  });

  const handle: ProcessHandle = {
    name: opts.name,
    pid: pty.pid,
    mode: "pty",
    exited,
    write(data: string) {
      if (exitResolved) return;
      pty.write(data);
    },
    resize(cols: number, rows: number) {
      if (exitResolved) return;
      mirror.resize(cols, rows);
      try {
        pty.resize(cols, rows);
      } catch {
        // exited between the guard and the call
      }
    },
    async kill(signal: NodeJS.Signals = "SIGKILL") {
      if (exitResolved) return;
      await killProcessTree(pty.pid, signal);
      await exited;
    },
    subscribeOutput(listener) {
      return mirror.subscribe(listener);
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

function toSignalName(signal: number | undefined): NodeJS.Signals | null {
  if (signal == null || signal === 0) return null;
  switch (signal) {
    case 1:
      return "SIGHUP";
    case 2:
      return "SIGINT";
    case 9:
      return "SIGKILL";
    case 15:
      return "SIGTERM";
    default:
      return null;
  }
}
