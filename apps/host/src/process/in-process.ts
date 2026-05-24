import { HostError } from "../lib/error";

import { createLogSink, type LogSink } from "./log-sink";
import type {
  ExitInfo,
  InProcessRunner,
  ProcessHandle,
  StartOptions,
} from "./types";

/**
 * In-process backend — invokes a JS task (`runner`) instead of spawning
 * an OS process, but exposes the same `ProcessHandle` shape as `batch`
 * and `pty` so the unified `processHost.{get,has,kill}` plumbing still
 * applies. Used by CI/CD step strategies that don't shell out (e.g.
 * `agent`, future `http` / `condition`).
 *
 * The `pid` is synthetic. `kill()` aborts the runner's `AbortController`
 * and waits for `exited` to resolve. `write()` / `resize()` are no-ops
 * (no stdin, no TTY).
 */

let nextSyntheticPid = 1_000_000;

export function startInProcessTask(opts: StartOptions): {
  handle: ProcessHandle;
  onExit: (cb: (info: ExitInfo) => void) => void;
} {
  if (!opts.runner) {
    throw HostError.badRequest(
      `mode "in-process" requires a 'runner' on process ${JSON.stringify(opts.name)}`,
    );
  }
  const runner: InProcessRunner = opts.runner;

  const sink: LogSink = createLogSink(opts.logPath, {
    truncate: opts.truncateLog !== false,
  });
  const abortController = new AbortController();
  const pid = nextSyntheticPid++;

  let exitResolved = false;
  let exitInfo: ExitInfo | null = null;
  const exitListeners: Array<(info: ExitInfo) => void> = [];

  const finish = (
    info: ExitInfo,
    resolve: (i: ExitInfo) => void,
  ): void => {
    if (exitResolved) return;
    exitResolved = true;
    exitInfo = info;
    setImmediate(async () => {
      await sink.close();
      resolve(info);
      for (const cb of exitListeners) cb(info);
    });
  };

  const exited = new Promise<ExitInfo>((resolve) => {
    // Defer the invocation by one tick so callers have a chance to
    // wire `onExit` / receive the handle before the runner can resolve.
    setImmediate(() => {
      runner({
        signal: abortController.signal,
        log: (chunk) => sink.write(chunk),
      }).then(
        (result) => finish(normaliseExit(result), resolve),
        (err) => {
          const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
          sink.write(`\n[in-process runner threw] ${msg}\n`);
          finish(
            { code: 1, signal: null },
            resolve,
          );
        },
      );
    });
  });

  const handle: ProcessHandle = {
    name: opts.name,
    pid,
    mode: "in-process",
    exited,
    write() {
      throw HostError.badRequest(
        `cannot write to in-process task ${JSON.stringify(opts.name)} — no stdin`,
      );
    },
    resize() {
      /* no-op: no terminal */
    },
    async kill() {
      if (exitResolved) return;
      abortController.abort();
      // Signal-killed convention: exit with 137 if the runner doesn't
      // resolve its own exit code in response to abort. Many runners
      // will, so prefer their value — race the abort default against
      // the runner's natural resolution.
      await Promise.race([
        exited.catch(() => undefined),
        new Promise<void>((resolve) =>
          setTimeout(() => {
            if (!exitResolved) {
              // Force-resolve with 137 if the runner ignored the abort
              // signal for too long. The runner's later resolution is
              // dropped because `finish` is guarded by `exitResolved`.
              const sentinel: ExitInfo = { code: 137, signal: "SIGKILL" };
              setImmediate(async () => {
                await sink.close();
                if (!exitResolved) {
                  exitResolved = true;
                  exitInfo = sentinel;
                  for (const cb of exitListeners) cb(sentinel);
                }
              });
            }
            resolve();
          }, 2_000),
        ),
      ]);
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

function normaliseExit(result: ExitInfo | number | void): ExitInfo {
  if (result == null) return { code: 0, signal: null };
  if (typeof result === "number") return { code: result, signal: null };
  // Preserve `output` if the runner included it.
  return result;
}
