/**
 * Public types for the ProcessHost. See `./index.ts` for the singleton
 * and `./pty.ts` / `./batch.ts` for the two backends. Handle lifetime
 * is the host process's lifetime — no recovery on restart.
 */

export type ProcessMode = "pty" | "batch" | "in-process";

/**
 * Async task body for `mode: "in-process"`. The runner writes whatever
 * progress / output it wants to the supplied `log` callback (which
 * appends to the same logfile a batch child would write to) and
 * resolves with the synthetic exit code. The runner MUST honour
 * `signal` — when it fires, the runner should stop work and resolve
 * with `137` (kill convention) or reject; the in-process backend then
 * reports the abort to `handle.exited`.
 *
 * `void`/`undefined` is treated as exit code 0, a bare number is
 * treated as `{ code: N }`. Throwing from the runner is reported as
 * `{ code: 1 }` and the thrown message is appended to the log.
 */
export type InProcessRunner = (ctx: InProcessRunnerContext) => Promise<
  ExitInfo | number | void
>;

export interface InProcessRunnerContext {
  /** Aborts when `handle.kill()` is called. */
  signal: AbortSignal;
  /** Append a chunk to the step's logfile. Same sink as batch's stdout. */
  log: (chunk: string | Buffer) => void;
}

export interface StartOptions {
  /** Unique identifier in the registry. Caller picks; collisions throw. */
  name: string;
  /** Absolute working directory for the child. Informational for `"in-process"`. */
  cwd: string;
  /**
   * Shell command passed to `/bin/sh -c`. Required for `pty`/`batch`;
   * ignored for `"in-process"` (the `runner` is the work unit).
   */
  command?: string;
  /** Extra env vars merged onto the host's env. */
  env?: Record<string, string>;
  /** Absolute path the child's combined stdout+stderr is appended to. */
  logPath: string;
  /**
   * `"pty"`: spawn under a pseudo-terminal (line editing, ANSI, TUI).
   * `"batch"`: spawn under `child_process.spawn` (no stdin, no TTY).
   * `"in-process"`: invoke `runner` inline — used by step strategies
   *   that don't shell out (agent, http, condition, …) so the unified
   *   `processHost.{get,has,kill}` plumbing still applies.
   */
  mode: ProcessMode;
  /** PTY column count. Ignored for `batch`/`in-process`. Default 80. */
  cols?: number;
  /** PTY row count. Ignored for `batch`/`in-process`. Default 24. */
  rows?: number;
  /** Required when `mode === "in-process"`; rejected otherwise. */
  runner?: InProcessRunner;
  /**
   * Truncate the logfile on open. Default `true` — every fresh
   * `processHost.start()` wants this. The retry wrapper passes
   * `false` for attempts ≥ 2 so retry banners and prior-attempt
   * output stay readable in the same file.
   */
  truncateLog?: boolean;
}

export type ExitInfo = {
  /** Process exit code, or `null` if killed by a signal. */
  code: number | null;
  /** Signal name (e.g. `"SIGKILL"`) if the process was killed. */
  signal: NodeJS.Signals | null;
  /**
   * Structured payload an in-process runner produced. Always
   * `undefined` for `batch`/`pty` (real processes can't produce
   * structured output through this channel). Surfaced via
   * `WaitForExitResult.output` to the CI/CD step lifecycle so it can
   * be persisted on the step_finished event.
   */
  output?: Record<string, unknown>;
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
  /**
   * Resolves when the child exits. Rejects only if the spawn itself
   * failed (e.g. ENOENT on `/bin/sh`).
   */
  readonly exited: Promise<ExitInfo>;
  /**
   * Send bytes to the child's stdin. Only valid for `pty` mode;
   * throws for `batch`. Encoded as UTF-8.
   */
  write(data: string): void;
  /**
   * Resize the PTY. No-op for `batch`.
   */
  resize(cols: number, rows: number): void;
  /**
   * Send a signal to the entire process group (default SIGKILL).
   * Idempotent — silently returns if the process is already gone.
   * Always returns a resolved promise once the child has actually
   * exited (or immediately if it was already gone).
   */
  kill(signal?: NodeJS.Signals): Promise<void>;
  /**
   * Subscribe to live output with a current-screen snapshot. Implemented
   * only for `pty` mode (interactive terminals); absent for
   * `batch`/`in-process`, so file-only / CI-CD streams fall back to
   * tailing the log file.
   */
  subscribeOutput?(listener: (chunk: string) => void): OutputSubscription;
}

export interface ProcessHost {
  start(opts: StartOptions): Promise<ProcessHandle>;
  get(name: string): ProcessHandle | undefined;
  has(name: string): boolean;
  list(): ProcessHandle[];
}
