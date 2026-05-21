import "server-only";

import { createWriteStream, type WriteStream } from "node:fs";

/**
 * Append-mode writable for a process's combined output. Created
 * *synchronously before* the child is spawned so the file-tail
 * consumer never misses output written before it attaches — the race
 * tmux's pipe-pane sleep dance used to work around.
 */
export interface LogSink {
  write(chunk: string | Buffer): void;
  close(): Promise<void>;
}

export function createLogSink(path: string): LogSink {
  const stream: WriteStream = createWriteStream(path, { flags: "a" });
  let closed = false;
  return {
    write(chunk) {
      if (closed) return;
      stream.write(chunk);
    },
    async close() {
      if (closed) return;
      closed = true;
      await new Promise<void>((resolve) => {
        stream.end(() => resolve());
      });
    },
  };
}
