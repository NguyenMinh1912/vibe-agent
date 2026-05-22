import "server-only";

import { createWriteStream, type WriteStream } from "node:fs";

/**
 * Writable for a process's combined output. Created synchronously
 * before the child is spawned so no output is lost to the file-tail
 * consumer.
 */
export interface LogSink {
  write(chunk: string | Buffer): void;
  close(): Promise<void>;
}

export interface LogSinkOptions {
  /** Truncate on open (default true). Pass false to append. */
  truncate?: boolean;
}

export function createLogSink(
  path: string,
  opts: LogSinkOptions = {},
): LogSink {
  const flags = opts.truncate === false ? "a" : "w";
  const stream: WriteStream = createWriteStream(path, { flags });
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
