import { spawn } from "node:child_process";

import { TerminalOutputParamsSchema } from "@vibe/host-protocol";

import { TERMINAL_TAIL_RETRY_MS } from "../lib/timings";

import type { StreamHandler } from "./registry";

/**
 * Streams a process's output by tailing the log file ProcessHost
 * appends to. Post-VIBE-188 the log file is guaranteed to exist by
 * the time `processHost.start()` returns (the log sink is wired
 * synchronously before spawn), so the tmux pipe-pane race the old
 * impl worked around no longer applies.
 *
 * Mirrors the behavior of the in-process `streamGlobalTerminalOutput`
 * / `streamSessionOutput` ReadableStream paths in apps/web — same
 * retry logic, same base64 encoding. The web side wraps these chunks
 * back into the existing `data: <base64>\n\n` SSE wire format for the
 * browser.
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
  const { outputPath } = parsed.data;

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

  // Retry once if tmux hasn't flushed any output yet.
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
