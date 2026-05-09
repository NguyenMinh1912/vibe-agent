import { z } from "zod";

import type { StreamHandler } from "./registry";

const EchoParamsSchema = z.object({
  /** Text to echo back, prefixed with the chunk index. */
  text: z.string().min(1).max(256),
  /** Number of chunks to emit before ending. */
  count: z.coerce.number().int().min(1).max(20).default(5),
  /** Milliseconds between chunks. */
  intervalMs: z.coerce.number().int().min(50).max(5_000).default(500),
});

/**
 * Demo subscription handler. Useful for end-to-end smoke tests of the
 * streaming proxy without needing a real tmux session or agent run.
 *
 * Emits `count` chunks with `{ index, message }` payloads, one every
 * `intervalMs` milliseconds, then sends `end`. Aborts immediately if the
 * client unsubscribes or the connection drops.
 */
export const echoStream: StreamHandler = (params, emitter) => {
  const parsed = EchoParamsSchema.safeParse(params);
  if (!parsed.success) {
    emitter.error(
      "bad_params",
      parsed.error.issues[0]?.message ?? "Invalid echo params",
    );
    return;
  }
  const { text, count, intervalMs } = parsed.data;

  let i = 0;
  const tick = () => {
    if (emitter.signal.aborted) return;
    emitter.emit({ index: i, message: `echo ${i}: ${text}` });
    i += 1;
    if (i >= count) {
      emitter.end("complete");
      return;
    }
    timer = setTimeout(tick, intervalMs);
  };

  let timer = setTimeout(tick, intervalMs);

  emitter.signal.addEventListener("abort", () => clearTimeout(timer));
};
