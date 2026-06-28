import { spawn } from "node:child_process";

import { TerminalOutputParamsSchema } from "@vibe/host-protocol";

import { TERMINAL_TAIL_RETRY_MS } from "../lib/timings";
import { processHost } from "../process";

import type { StreamHandler } from "./registry";

/**
 * Streams a process's output to the web app (which re-frames it for the
 * browser). For an interactive PTY — the handle exposes `subscribeOutput`
 * — it emits a **reset marker + current-screen snapshot + live tail** so a
 * reconnect rebuilds the exact current frame instead of replaying the whole
 * byte history (which corrupts an interactive TUI). Payloads:
 *   - `{ reset: true }`      → web sends `event: reset\n\n` to the browser
 *   - base64 string          → web sends `data: <base64>\n\n`
 *
 * For a file-only subscription (no live process — e.g. a finished CI/CD
 * step log) it falls back to tailing the log file from the start.
 */
export const terminalOutputStream: StreamHandler = async (
  rawParams,
  emitter,
) => {
  const parsed = TerminalOutputParamsSchema.safeParse(rawParams);
  if (!parsed.success) {
    emitter.error(
      "bad_params",
      parsed.error.issues[0]?.message ?? "Invalid terminal-output params",
    );
    return;
  }
  const { name, outputPath } = parsed.data;

  const handle = name ? processHost.get(name) : undefined;
  if (handle?.subscribeOutput) {
    // Reset first so the browser clears its terminal before the snapshot.
    emitter.emit({ reset: true });
    const sub = handle.subscribeOutput((chunk) =>
      emitter.emit(Buffer.from(chunk, "utf8").toString("base64")),
    );
    emitter.signal.addEventListener("abort", () => sub.unsubscribe());

    const snapshot = await sub.snapshot();
    if (emitter.signal.aborted) {
      sub.unsubscribe();
      return;
    }
    if (snapshot) {
      emitter.emit(Buffer.from(snapshot, "utf8").toString("base64"));
    }
    sub.goLive();
    return;
  }

  // File-only fallback: replay the log from byte 0 (after a reset so a
  // reconnect rebuilds into a clean terminal).
  emitter.emit({ reset: true });

  const startTail = (): ReturnType<typeof spawn> => {
    const proc = spawn("tail", ["-c", "+1", "-f", outputPath], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    proc.stdout.on("data", (chunk: Buffer) => {
      emitter.emit(chunk.toString("base64"));
    });
    proc.on("exit", () => emitter.end("tail_exited"));
    return proc;
  };

  let tail = startTail();

  // Retry once if the writer hasn't flushed any output yet.
  const retryTimer = setTimeout(() => {
    if (emitter.signal.aborted) return;
    if (tail.exitCode !== null) {
      tail = startTail();
    }
  }, TERMINAL_TAIL_RETRY_MS);

  emitter.signal.addEventListener("abort", () => {
    clearTimeout(retryTimer);
    try {
      tail.kill("SIGTERM");
    } catch {
      // ignore
    }
  });
};
