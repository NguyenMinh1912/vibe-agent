import { createWriteStream, type WriteStream } from "node:fs";

/**
 * Append-mode writable for a process's combined output. Created
 * *synchronously before* the child is spawned so no output is lost to
 * the file-tail consumer — there's no window during which the child is
 * writing but the sink isn't listening (the race tmux's pipe-pane
 * `sleep 86400` dance was working around).
 */

export interface LogSink {
  write(chunk: string | Buffer): void;
  /**
   * End the stream. Safe to call multiple times. Returns a promise that
   * resolves once buffered data is flushed.
   */
  close(): Promise<void>;
}

export function createLogSink(path: string): LogSink {
  // 'a' = create-or-append. flags map to fs.open() under the hood.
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
