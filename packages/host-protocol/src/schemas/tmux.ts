import { z } from "zod";

// ---- Bootstrap (new-session + pipe-pane + initial prompt) ------------

export const TmuxBootstrapRequestSchema = z.object({
  /** Tmux session name. Caller picks; collisions cause `tmux new-session` to fail. */
  name: z.string().min(1).max(128),
  /** Absolute path to start the shell in. */
  cwd: z.string().min(1),
  /** Command tmux passes to /bin/sh -c on session creation. */
  command: z.string().min(1),
  /** If non-empty, sent as keystrokes followed by Enter after the shell renders. */
  initialPrompt: z.string().default(""),
  /** Absolute path tmux pipes pane output to (used by the streaming handler). */
  outputPath: z.string().min(1),
  /**
   * Milliseconds to wait after session creation before enabling pipe-pane.
   * Shell sessions should pass ~800 so that bash/readline initialization
   * noise is not written to the log; claude sessions leave this at 0.
   */
  pipeDelayMs: z.number().int().min(0).max(5000).default(0),
});
export type TmuxBootstrapRequest = z.infer<typeof TmuxBootstrapRequestSchema>;

// ---- Has-session -----------------------------------------------------

export const TmuxHasSessionRequestSchema = z.object({
  name: z.string().min(1).max(128),
});
export type TmuxHasSessionRequest = z.infer<typeof TmuxHasSessionRequestSchema>;

export const TmuxHasSessionResponseSchema = z.object({
  exists: z.boolean(),
});
export type TmuxHasSessionResponse = z.infer<
  typeof TmuxHasSessionResponseSchema
>;

// ---- Kill (idempotent) -----------------------------------------------

export const TmuxKillSessionRequestSchema = z.object({
  name: z.string().min(1).max(128),
});
export type TmuxKillSessionRequest = z.infer<
  typeof TmuxKillSessionRequestSchema
>;

// ---- Send-keys -------------------------------------------------------

export const TmuxSendKeysRequestSchema = z.object({
  name: z.string().min(1).max(128),
  data: z.string(),
  /**
   * False (default) → `send-keys -l --` (literal, every byte verbatim).
   * True            → `send-keys --` (raw — keys like "Enter", "C-c" are
   *                   interpreted by tmux).
   */
  raw: z.boolean().default(false),
});
export type TmuxSendKeysRequest = z.infer<typeof TmuxSendKeysRequestSchema>;
