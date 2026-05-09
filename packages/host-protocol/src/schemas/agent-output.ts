import { z } from "zod";

/**
 * Params for the `agent-output` WS subscription. The host tails the
 * NDJSON file from `fromOffset`, polls `exitPath` + tmux liveness, and
 * emits one `event` chunk per NDJSON line until the run finishes —
 * then a single `exit` chunk and ends the subscription.
 */
export const AgentOutputParamsSchema = z.object({
  /** Tmux session running the launcher script. Used for liveness checks. */
  tmuxName: z.string().min(1).max(128),
  /** Absolute path the launcher redirects claude's stdout into. */
  ndjsonPath: z.string().min(1),
  /** Absolute path the launcher writes claude's stderr into. */
  errPath: z.string().min(1),
  /** Absolute path the launcher script writes the exit code to on completion. */
  exitPath: z.string().min(1),
  /**
   * Bytes already consumed and persisted in agent_events. The host tails
   * with `tail -c +<offset+1>` so a re-attach after a restart doesn't
   * re-emit lines that are already in the DB.
   */
  fromOffset: z.number().int().min(0).default(0),
});
export type AgentOutputParams = z.infer<typeof AgentOutputParamsSchema>;

// ---- Chunk payloads --------------------------------------------------

/**
 * One NDJSON line, parsed. `raw` is the parsed JSON (or `{type: "raw",
 * text}` if the line failed to parse — same fallback the in-process
 * parser used). `endOffset` is the byte position right after this line,
 * used to advance `sessions.agent_ndjson_offset` after the DB write.
 */
export const AgentOutputEventChunkSchema = z.object({
  kind: z.literal("event"),
  raw: z.unknown(),
  endOffset: z.number().int().nonnegative(),
});
export type AgentOutputEventChunk = z.infer<typeof AgentOutputEventChunkSchema>;

/**
 * Run finished. Either the launcher script wrote an exit code to
 * `exitPath` (success/failure) or the tmux session disappeared without
 * one (cancelled / tmux crashed). `stderr` is captured from `errPath`
 * at exit time so the web side can format the finish-comment without
 * needing a separate read-stderr RPC.
 */
export const AgentOutputExitChunkSchema = z.object({
  kind: z.literal("exit"),
  /** Null when the tmux session vanished without writing the sentinel. */
  exitCode: z.number().int().nullable(),
  reason: z.enum(["sentinel", "tmux_gone"]),
  stderr: z.string(),
});
export type AgentOutputExitChunk = z.infer<typeof AgentOutputExitChunkSchema>;

export const AgentOutputChunkSchema = z.discriminatedUnion("kind", [
  AgentOutputEventChunkSchema,
  AgentOutputExitChunkSchema,
]);
export type AgentOutputChunk = z.infer<typeof AgentOutputChunkSchema>;

// ---- Cleanup ---------------------------------------------------------

/**
 * Delete the per-run /tmp files (NDJSON, err, exit, script, prompt,
 * mcp.json). Web calls this from `finalize()` once it's done reading
 * stderr / extracting metadata. Host tolerates missing paths.
 */
export const AgentCleanupRequestSchema = z.object({
  paths: z.array(z.string().min(1)).max(32),
});
export type AgentCleanupRequest = z.infer<typeof AgentCleanupRequestSchema>;
