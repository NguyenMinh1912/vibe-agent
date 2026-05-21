import "server-only";

import { ApiError } from "@/lib/api";

import { startBatchProcess } from "./batch";
import { startPtyProcess } from "./pty";
import type { ProcessHandle, ProcessHost, StartOptions } from "./types";

/**
 * In-process registry of live ProcessHandles. Mirrors the host-side
 * impl in `apps/host/src/process/registry.ts`. Persistence is
 * process-local — a web restart wipes the map, and global terminals
 * / preview tabs whose process is gone surface as "terminated" in the
 * UI (same lifetime contract as the post-VIBE-178 agent runtime).
 */
export function createProcessHost(): ProcessHost {
  const handles = new Map<string, ProcessHandle>();

  function start(opts: StartOptions): Promise<ProcessHandle> {
    if (handles.has(opts.name)) {
      throw ApiError.conflict(
        `process ${JSON.stringify(opts.name)} is already running`,
      );
    }
    const started =
      opts.mode === "pty" ? startPtyProcess(opts) : startBatchProcess(opts);
    handles.set(opts.name, started.handle);
    started.onExit(() => {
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
