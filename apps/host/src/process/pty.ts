import { spawn as ptySpawn, type IPty } from "@homebridge/node-pty-prebuilt-multiarch";

import { killProcessTree } from "./kill-tree";
import { createLogSink, type LogSink } from "./log-sink";
import type { ExitInfo, ProcessHandle, StartOptions } from "./types";

/**
 * PTY backend — used for surfaces that need real terminal semantics
 * (line editing, ANSI, alt-screen, 256-color): session shells, global
 * terminals, project preview.
 *
 * Wire order matters: open the log sink *before* spawning so the very
 * first byte of output is captured. node-pty itself emits a synthetic
 * "process exited with code N" line on exit which we let through into
 * the log so consumers can see why a fast-failing shell died.
 */
export function startPtyProcess(opts: StartOptions): {
  handle: ProcessHandle;
  /** Called when the registry wants to be notified the process exited. */
  onExit: (cb: (info: ExitInfo) => void) => void;
} {
  const sink: LogSink = createLogSink(opts.logPath);

  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    ...(opts.env ?? {}),
  };

  // Spawn under `sh -c <command>`. Same shape as the old tmux
  // new-session: tmux passed the command to /bin/sh under the hood.
  const pty: IPty = ptySpawn("/bin/sh", ["-c", opts.command], {
    name: "xterm-256color",
    cols: opts.cols ?? 80,
    rows: opts.rows ?? 24,
    cwd: opts.cwd,
    env,
  });

  let exitResolved = false;
  let exitInfo: ExitInfo | null = null;
  const exitListeners: Array<(info: ExitInfo) => void> = [];

  pty.onData((data) => sink.write(data));

  const exited = new Promise<ExitInfo>((resolve) => {
    pty.onExit(({ exitCode, signal }) => {
      if (exitResolved) return;
      exitResolved = true;
      const info: ExitInfo = {
        code: exitCode,
        signal: toSignalName(signal),
      };
      exitInfo = info;
      // Wait for the log sink to drain to disk *before* resolving so
      // callers awaiting `exited` can read the file with confidence.
      // The setImmediate gives any in-flight pty.onData chunks that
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
    pid: pty.pid,
    mode: "pty",
    exited,
    write(data: string) {
      if (exitResolved) return;
      pty.write(data);
    },
    resize(cols: number, rows: number) {
      if (exitResolved) return;
      try {
        pty.resize(cols, rows);
      } catch {
        // Process exited between the guard and the resize call. Ignore.
      }
    },
    async kill(signal: NodeJS.Signals = "SIGKILL") {
      if (exitResolved) return;
      // node-pty calls setsid() under the hood, so pty.pid is the
      // session/process-group leader. Killing the whole group is one
      // syscall.
      await killProcessTree(pty.pid, signal);
      await exited;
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
  // node-pty gives a numeric signal; map the few we care about. Anything
  // else is fine to surface as null — callers only special-case SIGKILL
  // for the "user cancelled" path.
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
