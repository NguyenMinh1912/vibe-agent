/**
 * Web-side ProcessHost types. Mirrors `apps/host/src/process/types.ts`
 * so Phase 6 (protocol unification) is a mechanical rename.
 *
 * Web uses this module for the in-process HostClient path — global
 * terminals, project preview, and (in Phase 5) session shells. The
 * paired-host setup talks to apps/host's ProcessHost over WS-RPC
 * instead; both implementations expose the same shape.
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
  readonly exited: Promise<ExitInfo>;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: NodeJS.Signals): Promise<void>;
}

export interface ProcessHost {
  start(opts: StartOptions): Promise<ProcessHandle>;
  get(name: string): ProcessHandle | undefined;
  has(name: string): boolean;
  list(): ProcessHandle[];
}
