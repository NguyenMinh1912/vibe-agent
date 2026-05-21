import { HostError } from "../lib/error";

import { startBatchProcess } from "./batch";
import { startPtyProcess } from "./pty";
import type { ProcessHandle, ProcessHost, StartOptions } from "./types";

/**
 * In-process registry of live ProcessHandles, keyed by their caller-
 * supplied `name`. Mirrors the role that tmux's named-session lookup
 * played: `has(name)` answers "is this still running?" and `get(name)`
 * returns the handle to write keystrokes to / kill.
 *
 * Handles are auto-removed from the map when the process exits.
 * Persistence is intentionally process-local — a host restart wipes
 * the map and the web reconciler marks orphaned rows as failed (same
 * pattern as the post-VIBE-178 agent runtime).
 */
export function createProcessHost(): ProcessHost {
  const handles = new Map<string, ProcessHandle>();

  function start(opts: StartOptions): Promise<ProcessHandle> {
    if (handles.has(opts.name)) {
      throw HostError.conflict(
        `process ${JSON.stringify(opts.name)} is already running`,
      );
    }
    const started =
      opts.mode === "pty" ? startPtyProcess(opts) : startBatchProcess(opts);
    handles.set(opts.name, started.handle);
    started.onExit(() => {
      // Only delete if the current entry is still our handle —
      // protects against the (theoretical) race where the caller
      // reused the name after exit before the listener fired.
      if (handles.get(opts.name) === started.handle) {
        handles.delete(opts.name);
      }
    });
    return Promise.resolve(started.handle);
  }

  return {
    start,
    get: (name) => handles.get(name),
    has: (name) => handles.has(name),
    list: () => Array.from(handles.values()),
  };
}
