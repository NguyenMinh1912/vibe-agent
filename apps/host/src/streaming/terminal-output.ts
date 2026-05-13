import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";

import { TerminalOutputParamsSchema } from "@vibe/host-protocol";

import { TERMINAL_TAIL_RETRY_MS } from "../lib/timings";
import { tmuxPipePane } from "../tmux";

import type { StreamHandler } from "./registry";

/**
 * Streams a tmux pane's output by tailing the file the pane is piped
 * into. Re-enables `pipe-pane` only on first connect (when the log file
 * doesn't exist yet); `pipe-pane -o` toggles, so calling it again on an
 * already-piping pane would silence it.
 *
 * Mirrors the behavior of the in-process `streamGlobalTerminalOutput` /
 * `streamSessionOutput` ReadableStream paths in apps/web — same retry
 * logic, same base64 encoding. The web side wraps these chunks back into
 * the existing `data: <base64>\n\n` SSE wire format for the browser.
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

  // Same approach as the in-process impl: only re-enable pipe-pane if the
  // log file is missing. Skip entirely for file-only subscriptions (no
  // tmux name) — those just tail the log directly.
  try {
    await stat(outputPath);
  } catch {
    if (name) {
      await tmuxPipePane(name, outputPath).catch(() => undefined);
    }
  }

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
