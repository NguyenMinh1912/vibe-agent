import { z } from "zod";

/**
 * Params for the `terminal-output` WS subscription. The host re-enables
 * tmux pipe-pane on first subscribe (only if the log file is missing,
 * since `pipe-pane -o` toggles), then tails `outputPath` and emits
 * base64-encoded chunks until the client unsubscribes.
 *
 * `name` is optional: CI/CD step streams point at a plain log file that
 * was already piped by the run controller (and its tmux session is gone
 * by the time the user opens the run detail), so there is nothing to
 * re-attach to. The host just tails `outputPath` directly.
 */
export const TerminalOutputParamsSchema = z.object({
  /** Tmux session name to subscribe to. Omit for file-only subscriptions (e.g. finished CI/CD steps). */
  name: z.string().min(1).max(128).optional(),
  /** Absolute path to the file tmux pipe-panes pane output into. */
  outputPath: z.string().min(1),
});
export type TerminalOutputParams = z.infer<typeof TerminalOutputParamsSchema>;

/** Chunk payload for the `terminal-output` stream — base64-encoded raw bytes. */
export const TerminalOutputChunkSchema = z.string();
export type TerminalOutputChunk = z.infer<typeof TerminalOutputChunkSchema>;
