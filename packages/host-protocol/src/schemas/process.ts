import { z } from "zod";

/**
 * Process-management RPCs on the agent-link WS. Replaces the legacy
 * `tmux.*` schemas (deleted in VIBE-188 phase 6); the host now runs
 * every process through `apps/host/src/process` (node-pty for PTY-mode
 * surfaces, child_process.spawn for batch).
 *
 * The wire shape is intentionally minimal — name, cwd, command, and
 * a log path. `mode` is implied by the surface (sessions / global
 * terminals / project preview always run PTY; CI/CD steps batch via
 * a different RPC entirely) so callers don't need to pick.
 */

// ---- Start ----------------------------------------------------------

/**
 * Copy-seed an isolated config home before the PTY launches (codex
 * `CODEX_HOME`). The fs side-effects run on whichever host owns the PTY —
 * which is why they ride along the start request instead of being applied
 * web-side: a paired host's filesystem is the one that must hold the
 * seeded dir. Mirrors `CliLaunchSeed` in `@vibe/cli-agents`.
 */
export const ProcessSeedSchema = z.object({
  /** Base config dir to copy from. */
  baseDir: z.string().min(1),
  /** Session-scoped home dir to copy into (also the launch's CODEX_HOME). */
  homeDir: z.string().min(1),
  /** Basenames to copy (missing ones are skipped). */
  copy: z.array(z.string()),
});
export type ProcessSeed = z.infer<typeof ProcessSeedSchema>;

/** A file the host writes before launch (adapter-provided content). */
export const ProcessSeedFileSchema = z.object({
  /** Absolute path. */
  path: z.string().min(1),
  content: z.string(),
});
export type ProcessSeedFile = z.infer<typeof ProcessSeedFileSchema>;

export const ProcessStartRequestSchema = z.object({
  /** Stable handle identifier. Caller picks; collisions throw. */
  name: z.string().min(1).max(128),
  /** Absolute path to start the shell in. */
  cwd: z.string().min(1),
  /** Command passed to `/bin/sh -c`. */
  command: z.string().min(1),
  /**
   * Extra environment variables merged onto the host's env for the spawned
   * process. Used to pass an agent's credential env / CLAUDE_CONFIG_DIR to
   * a PTY-launched `claude` CLI without leaking secrets into the command
   * string or the tailed log. Omitted for plain shell sessions.
   */
  env: z.record(z.string(), z.string()).optional(),
  /** Optional initial input; bytes written to the PTY after spawn. */
  initialPrompt: z.string().default(""),
  /** Absolute path the process's stdout+stderr is appended to. */
  outputPath: z.string().min(1),
  /**
   * Optional config-home seed applied on the PTY's host before spawn:
   * mkdir the home dir + copy a few files out of a base dir (codex
   * `CODEX_HOME`). Lets codex run on a paired host, where the seeded dir
   * must live on the host's filesystem, not the web app's.
   */
  seed: ProcessSeedSchema.optional(),
  /** Optional files the host writes before launch (adapter-provided content). */
  files: z.array(ProcessSeedFileSchema).optional(),
});
export type ProcessStartRequest = z.infer<typeof ProcessStartRequestSchema>;

// ---- Has ------------------------------------------------------------

export const ProcessHasRequestSchema = z.object({
  name: z.string().min(1).max(128),
});
export type ProcessHasRequest = z.infer<typeof ProcessHasRequestSchema>;

export const ProcessHasResponseSchema = z.object({
  exists: z.boolean(),
});
export type ProcessHasResponse = z.infer<typeof ProcessHasResponseSchema>;

// ---- Kill (idempotent) ---------------------------------------------

export const ProcessKillRequestSchema = z.object({
  name: z.string().min(1).max(128),
});
export type ProcessKillRequest = z.infer<typeof ProcessKillRequestSchema>;

// ---- Write ----------------------------------------------------------

export const ProcessWriteRequestSchema = z.object({
  name: z.string().min(1).max(128),
  /** UTF-8 bytes sent to the process's stdin verbatim. */
  data: z.string(),
});
export type ProcessWriteRequest = z.infer<typeof ProcessWriteRequestSchema>;

// ---- Resize ---------------------------------------------------------

export const ProcessResizeRequestSchema = z.object({
  name: z.string().min(1).max(128),
  /** New PTY dimensions in character cells. No-op for batch processes. */
  cols: z.number().int().min(1).max(2000),
  rows: z.number().int().min(1).max(2000),
});
export type ProcessResizeRequest = z.infer<typeof ProcessResizeRequestSchema>;
