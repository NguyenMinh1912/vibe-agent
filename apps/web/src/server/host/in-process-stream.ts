import "server-only";

import { spawn } from "node:child_process";

import { processHost } from "@/server/process";
import type { ProcessHandle } from "@/server/process";

/**
 * SSE-formatted ReadableStream that delivers a process/terminal's output
 * to the browser. Frame format: `event: reset\n\n` (clear the client
 * terminal before the snapshot), `data: <base64>\n\n` per chunk, plus a
 * 15s `: ping\n\n` heartbeat. `pumpSseStream` (ws/handlers.ts) decodes it.
 *
 * For an interactive PTY (the handle exposes `subscribeOutput`) we send a
 * **reset + current-screen snapshot + live tail** so a reconnect rebuilds
 * the exact current frame. Replaying the whole raw byte log instead — the
 * old `tail -c +1` behaviour — corrupts an interactive TUI on reconnect,
 * because its cursor-addressed redraws stack on top of the existing screen.
 *
 * For file-only callers with no live PTY handle (e.g. a finished CI-CD
 * step log) we fall back to tailing the log file from the start.
 */
export function inProcessStreamProcessOutput(
  name: string,
  outputPath: string,
  signal: AbortSignal,
): ReadableStream<Uint8Array> {
  const handle = processHost.get(name);
  if (handle?.subscribeOutput) {
    return snapshotStream(handle, signal);
  }
  return tailStream(outputPath, signal);
}

const encoder = new TextEncoder();

function dataFrameFor(chunk: string): string {
  return `data: ${Buffer.from(chunk, "utf8").toString("base64")}\n\n`;
}

/** reset → snapshot → live, driven off the PTY's screen mirror. */
function snapshotStream(
  handle: ProcessHandle,
  signal: AbortSignal,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      const send = (frame: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(frame));
        } catch {
          close();
        }
      };

      // Reset first so the client clears any stale frame before the
      // snapshot — this is what makes a reconnect/remount rebuild cleanly.
      send(`event: reset\n\n`);

      const sub = handle.subscribeOutput!((chunk) => send(dataFrameFor(chunk)));
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      const cleanup = () => {
        if (heartbeat) clearInterval(heartbeat);
        sub.unsubscribe();
        close();
      };
      signal.addEventListener("abort", cleanup);

      const snapshot = await sub.snapshot();
      if (signal.aborted || closed) {
        sub.unsubscribe();
        return;
      }
      if (snapshot) send(dataFrameFor(snapshot));
      sub.goLive();

      heartbeat = setInterval(() => send(`: ping\n\n`), 15_000);
    },
  });
}

/** Fallback for file-only streams (no live PTY): tail the log from byte 0. */
function tailStream(
  outputPath: string,
  signal: AbortSignal,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      const send = (frame: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(frame));
        } catch {
          close();
        }
      };

      // Reset so a reconnect replays the file into a clean terminal
      // rather than stacking on the previous content.
      send(`event: reset\n\n`);

      const startTail = (): ReturnType<typeof spawn> => {
        const proc = spawn("tail", ["-c", "+1", "-f", outputPath], {
          stdio: ["ignore", "pipe", "pipe"],
        });
        proc.stdout.on("data", (chunk: Buffer) => {
          send(`data: ${chunk.toString("base64")}\n\n`);
        });
        proc.on("exit", () => close());
        return proc;
      };

      let tail = startTail();

      // Retry once after 200ms if the writer hasn't flushed any output yet.
      const retryTimer = setTimeout(() => {
        if (closed) return;
        if (tail.exitCode !== null) {
          tail = startTail();
        }
      }, 200);

      const heartbeat = setInterval(() => send(`: ping\n\n`), 15_000);

      signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
        clearTimeout(retryTimer);
        try {
          tail.kill("SIGTERM");
        } catch {
          // ignore
        }
        close();
      });
    },
  });
}
