import { HostError } from "../lib/error";

import { startBatchProcess } from "./batch";
import { startInProcessTask } from "./in-process";
import { startPtyProcess } from "./pty";
import type { ProcessHandle, ProcessHost, StartOptions } from "./types";

/**
 * In-process registry of live ProcessHandles, keyed by `name`.
 * `has(name)` answers "is this still running?"; `get(name)` returns
 * the handle to write to / kill. Handles auto-remove on exit. State
 * is process-local — a host restart wipes the map and the web
 * reconciler marks orphaned rows as failed.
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
      opts.mode === "pty"
        ? startPtyProcess(opts)
        : opts.mode === "in-process"
          ? startInProcessTask(opts)
          : startBatchProcess(opts);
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
