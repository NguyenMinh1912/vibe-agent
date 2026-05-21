/**
 * Public types for the ProcessHost. See `./index.ts` for the singleton
 * and `./pty.ts` / `./batch.ts` for the two backends.
 *
 * ProcessHost replaces the tmux primitives that used to back session
 * shells, global terminals, project preview, and CI/CD steps. The
 * lifetime contract changed from "survives across host restart" (tmux)
 * to "dies with the owning Node process" — same as the post-VIBE-178
 * Agent SDK runtime.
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
}

export interface ProcessHost {
  start(opts: StartOptions): Promise<ProcessHandle>;
  get(name: string): ProcessHandle | undefined;
  has(name: string): boolean;
  list(): ProcessHandle[];
}
