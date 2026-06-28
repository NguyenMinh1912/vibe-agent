import { spawn as ptySpawn, type IPty } from "@homebridge/node-pty-prebuilt-multiarch";

import { HostError } from "../lib/error";

import { killProcessTree } from "./kill-tree";
import { createLogSink, type LogSink } from "./log-sink";
import { createScreenMirror } from "./screen-mirror";
import type { ExitInfo, ProcessHandle, StartOptions } from "./types";

/**
 * PTY backend — for surfaces that need real terminal semantics (line
 * editing, ANSI, alt-screen, 256-color): session shells, global
 * terminals, project preview. The log sink is opened synchronously
 * before spawn so no output is lost to a tail consumer that attaches
 * later.
 */
export function startPtyProcess(opts: StartOptions): {
  handle: ProcessHandle;
  /** Called when the registry wants to be notified the process exited. */
  onExit: (cb: (info: ExitInfo) => void) => void;
} {
  if (opts.command == null) {
    throw HostError.badRequest(
      `mode "pty" requires a 'command' on process ${JSON.stringify(opts.name)}`,
    );
  }
  const command = opts.command;
  const sink: LogSink = createLogSink(opts.logPath, {
    truncate: opts.truncateLog !== false,
  });

  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    ...(opts.env ?? {}),
  };

  const cols = opts.cols ?? 80;
  const rows = opts.rows ?? 24;
  const pty: IPty = ptySpawn("/bin/sh", ["-c", command], {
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
      // setImmediate gives any in-flight onData chunks queued on the
      // same tick a chance to land in the sink before we close it.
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
        // Process exited between the guard and the resize call. Ignore.
      }
    },
    async kill(signal: NodeJS.Signals = "SIGKILL") {
      if (exitResolved) return;
      // node-pty calls setsid() so pty.pid is the process-group leader.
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
