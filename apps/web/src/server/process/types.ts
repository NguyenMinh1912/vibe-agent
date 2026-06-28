/**
 * Web-side ProcessHost types. Mirror of `apps/host/src/process/types.ts`
 * — used by the in-process HostClient path (global terminals, project
 * preview, session shells). The paired-host setup talks to apps/host's
 * ProcessHost over WS-RPC instead; both implementations expose the
 * same shape.
 */

export type ProcessMode = "pty" | "batch";

export interface StartOptions {
  /** Unique identifier in the registry. Caller picks; collisions throw. */
  name: string;
  /** Absolute working directory for the child. */
  cwd: string;
  /** Shell command passed to `/bin/sh -c`. */
  command: string;
  /** Extra env vars merged onto the host's env. */
  env?: Record<string, string>;
  /** Absolute path the child's combined stdout+stderr is appended to. */
  logPath: string;
  /**
   * `"pty"`: spawn under a pseudo-terminal (line editing, ANSI, TUI).
   * `"batch"`: spawn under `child_process.spawn` (no stdin, no TTY).
   */
  mode: ProcessMode;
  /** PTY column count. Ignored for `batch`. Default 80. */
  cols?: number;
  /** PTY row count. Ignored for `batch`. Default 24. */
  rows?: number;
}

export type ExitInfo = {
  /** Process exit code, or `null` if killed by a signal. */
  code: number | null;
  /** Signal name (e.g. `"SIGKILL"`) if the process was killed. */
  signal: NodeJS.Signals | null;
};

/**
 * Live attachment to a PTY's output. Returned by
 * `ProcessHandle.subscribeOutput`. The handle keeps a headless terminal
 * mirror of the PTY's current screen so a (re)connecting client can be
 * handed a coherent snapshot of the current frame instead of replaying
 * the whole byte history (which corrupts an interactive TUI on reconnect).
 *
 * Usage contract (the producer drives it): register first, then await
 * `snapshot()`, send it, then call `goLive()` to flush any chunks that
 * arrived during snapshotting and switch the listener to live passthrough.
 * This guarantees the listener sees `reset → snapshot → live` with no
 * gap and no overlap.
 */
export interface OutputSubscription {
  /**
   * Resolves with the current screen as an ANSI string (may be `""`).
   * Flushes the mirror's parser first so the boundary is exact: the
   * snapshot contains everything written before this call and nothing
   * delivered to the listener afterward.
   */
  snapshot(): Promise<string>;
  /** Flush chunks buffered during snapshotting, then go live. */
  goLive(): void;
  /** Detach the listener. */
  unsubscribe(): void;
}

export interface ProcessHandle {
  readonly name: string;
  readonly pid: number;
  readonly mode: ProcessMode;
  readonly exited: Promise<ExitInfo>;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: NodeJS.Signals): Promise<void>;
  /**
   * Subscribe to live output with a current-screen snapshot. Implemented
   * only for `pty` mode (interactive terminals); absent for `batch`, so
   * file-only / CI-CD streams fall back to tailing the log file.
   */
  subscribeOutput?(listener: (chunk: string) => void): OutputSubscription;
}

export interface ProcessHost {
  start(opts: StartOptions): Promise<ProcessHandle>;
  get(name: string): ProcessHandle | undefined;
  has(name: string): boolean;
  list(): ProcessHandle[];
}
