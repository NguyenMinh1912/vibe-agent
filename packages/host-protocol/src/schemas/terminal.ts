import { z } from "zod";

/**
 * Params for the `terminal-output` WS subscription. The host tails
 * `outputPath` and emits base64-encoded chunks until the client
 * unsubscribes. Post-VIBE-188 the log file is always written by
 * `apps/host/src/process` (PTY or batch backend); the file exists by
 * the time the writer's `start()` returns, so there's no first-connect
 * race to work around.
 *
 * `name` is optional and used only as a hint to the host — CI/CD step
 * streams subscribe to a plain log file with no live process owner.
 */
export const TerminalOutputParamsSchema = z.object({
  /** Process handle name. Omit for file-only subscriptions (e.g. finished CI/CD steps). */
  name: z.string().min(1).max(128).optional(),
  /** Absolute path to the log file the process writer appends to. */
  outputPath: z.string().min(1),
});
export type TerminalOutputParams = z.infer<typeof TerminalOutputParamsSchema>;

/**
 * Payload for the `terminal-output` stream. Either:
 *   - a base64-encoded chunk of raw output bytes (the current-screen
 *     snapshot is delivered as the first such chunk), or
 *   - a `{ reset: true }` control marker emitted before the snapshot so the
 *     browser clears its terminal — a reconnect then rebuilds the current
 *     frame instead of stacking the host's output on the existing screen.
 */
export const TerminalOutputChunkSchema = z.union([
  z.string(),
  z.object({ reset: z.literal(true) }),
]);
export type TerminalOutputChunk = z.infer<typeof TerminalOutputChunkSchema>;
