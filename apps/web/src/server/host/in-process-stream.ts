import "server-only";

import { spawn } from "node:child_process";

/**
 * SSE-formatted ReadableStream that tails the log file ProcessHost
 * writes for a session/terminal. Same wire format used by the
 * in-process session stream and global-terminal stream routes have
 * been emitting since before the host service existed:
 * `data: <base64>\n\n` per chunk plus a 15s `: ping\n\n` heartbeat.
 *
 * Post-VIBE-188 the file is guaranteed to exist by the time
 * `processHost.start()` returns (the log sink is wired synchronously
 * before spawn), so the tmux pipe-pane race the old impl worked
 * around no longer applies.
 */
export function inProcessStreamTmuxOutput(
  _name: string,
  outputPath: string,
  signal: AbortSignal,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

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

      // Retry once after 200ms if tmux hasn't flushed any output yet.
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
