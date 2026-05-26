import "server-only";

import type {
  InstallLogStream,
  InstallOptions,
} from "@/lib/validations/install-job-schema";

/**
 * Manager-provided callbacks a strategy invokes as it runs. The
 * strategy never touches the database directly — it pushes events
 * through these hooks so the manager owns persistence + subscriber
 * fan-out.
 */
export type InstallStrategyContext = {
  /** ID of the host this install is targeting (for DB lookups). */
  hostId: string;
  /** The host's plaintext API key (only available at job-creation time). */
  hostKey: string;
  /** Base URL the host will dial back into (origin only, no trailing slash). */
  webUrl: string;
  /** Persist + broadcast a log line. */
  log: (stream: InstallLogStream, data: string) => void;
  /** Strategy resolved a stable child identity (OS pid / container id). */
  onSpawn: (childPid: number | string) => void;
  /** Strategy declares the install is fully successful (e.g. host's WS connected). */
  markSucceeded: () => void;
  /** Strategy failed (either before spawn or after). */
  fail: (message: string) => void;
  /** The user requested a cancel — record it. */
  cancel: () => void;
  /**
   * Child process exited unexpectedly. If the job hasn't already
   * reached a terminal state, the manager finalises it as failed
   * (or success if `cleanExit` and we hadn't otherwise declared).
   */
  onExit: (cleanExit: boolean, error?: string) => void;
  /** True after `cancel()` was requested on the handle. */
  isCancelled: () => boolean;
};

export type InstallStrategyHandle = {
  /** Send the equivalent of SIGTERM to the strategy's child. */
  kill: () => void;
  /** Resolves once the strategy's child has fully exited. */
  awaitExit: Promise<void>;
};

export type InstallStrategy = (
  ctx: InstallStrategyContext,
  options: InstallOptions,
) => InstallStrategyHandle;
