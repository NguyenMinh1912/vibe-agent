import { z } from "zod";

import { AgentLaunchRequestSchema, AgentRuntimeSchema } from "./agent";

/**
 * Higher-level agent-run lifecycle owned by the host service. Wraps the
 * existing `agent-launch` (which only spawns claude in tmux) with state:
 * the host runtime registers each run, owns its NDJSON tail loop, and
 * exposes lifecycle endpoints for cancel + listing active runs.
 *
 * This is the Phase B protocol surface. Phase C will start writing the
 * events into host SQLite under the same wire shape.
 */

// ---- Run --------------------------------------------------------------

// Same payload as AgentLaunchRequest — the runtime delegates spawn to the
// existing launcher. Defined as a re-export so future divergence (extra
// metadata, opaque session token) doesn't break the launch endpoint.
export const AgentRunRequestSchema = AgentLaunchRequestSchema;
export type AgentRunRequest = z.infer<typeof AgentRunRequestSchema>;

export const AgentRunResponseSchema = z.object({
  /**
   * Synthetic label tracked by the SDK runtime. Pre-VIBE-188 this was a
   * real tmux session name running the legacy launcher script; the SDK
   * runtime now owns no external process, so the field is vestigial and
   * unbound to any UI binding. Kept on the wire for back-compat.
   */
  processName: z.string(),
  /** Absolute paths the host's runtime tails / polls / cleans up. */
  ndjsonPath: z.string(),
  errPath: z.string(),
  exitPath: z.string(),
  scriptPath: z.string(),
  promptPath: z.string(),
  mcpConfigPath: z.string(),
  /** Path to the optional `--append-system-prompt` tmp file. */
  systemPromptPath: z.string(),
});
export type AgentRunResponse = z.infer<typeof AgentRunResponseSchema>;

// ---- Cancel -----------------------------------------------------------

export const AgentCancelRequestSchema = z.object({
  sessionId: z.string().min(1).max(128),
});
export type AgentCancelRequest = z.infer<typeof AgentCancelRequestSchema>;

// ---- Context usage ---------------------------------------------------

/**
 * Live `/context` breakdown for a running session. Wraps the SDK's
 * own `SDKControlGetContextUsageResponse` shape so the wire keeps a
 * `status: "live" | "stopped"` envelope around it — when the session
 * has no live `Query` handle, the host returns `stopped` and the
 * client falls back to the event-derived summary it already shows.
 *
 * The inner `usage` body is kept opaque on the wire (`z.unknown()`)
 * because the SDK's response shape evolves independently. Consumers
 * cast it to `SDKControlGetContextUsageResponse` at the read site;
 * both web and host depend on `@anthropic-ai/claude-agent-sdk`, so
 * the type is available everywhere it's needed.
 */
export const AgentContextUsageRequestSchema = z.object({
  sessionId: z.string().min(1).max(128),
});
export type AgentContextUsageRequest = z.infer<
  typeof AgentContextUsageRequestSchema
>;

export const AgentContextUsageResponseSchema = z.union([
  z.object({ status: z.literal("stopped") }),
  z.object({ status: z.literal("live"), usage: z.unknown() }),
]);
export type AgentContextUsageResponse = z.infer<
  typeof AgentContextUsageResponseSchema
>;

// ---- Active list ------------------------------------------------------

export const ActiveAgentRunSchema = z.object({
  sessionId: z.string(),
  processName: z.string(),
  startedAt: z.string(),
});
export type ActiveAgentRun = z.infer<typeof ActiveAgentRunSchema>;

export const ListActiveAgentRunsResponseSchema = z.object({
  runs: z.array(ActiveAgentRunSchema),
});
export type ListActiveAgentRunsResponse = z.infer<
  typeof ListActiveAgentRunsResponseSchema
>;

// ---- Reattach (used by the web reconciler post-restart) ---------------

export const AgentReattachRequestSchema = z.object({
  sessionId: z.string().min(1).max(128),
  processName: z.string().min(1).max(128),
  ndjsonPath: z.string().min(1),
  errPath: z.string().min(1),
  exitPath: z.string().min(1),
  scriptPath: z.string().min(1),
  promptPath: z.string().min(1),
  mcpConfigPath: z.string().min(1),
  systemPromptPath: z.string().min(1),
  fromOffset: z.number().int().nonnegative().default(0),
});
export type AgentReattachRequest = z.infer<typeof AgentReattachRequestSchema>;

// ---- WS subscription params + chunks ----------------------------------

/**
 * Params for the `agent-events` WS subscription. The host runtime serves
 * this off its own per-session bus + an NDJSON re-tail when fromOffset is
 * behind the current head, so multiple subscribers (web replicas,
 * reconciler re-attaches) all see a consistent stream.
 */
export const AgentEventStreamParamsSchema = z.object({
  sessionId: z.string().min(1).max(128),
  fromOffset: z.number().int().nonnegative().default(0),
});
export type AgentEventStreamParams = z.infer<
  typeof AgentEventStreamParamsSchema
>;

/**
 * One parsed NDJSON line.
 *
 * - `eventId` is the host's UUID for this event (the same id used in
 *   the host's SQLite + outbox). Web persists it so the outbox relay
 *   can dedupe with `ON CONFLICT (event_id) DO NOTHING`. Optional only
 *   for backwards compatibility with subscribers running before the
 *   host added it to its broadcast.
 * - `endOffset` is the byte position right after this line.
 */
export const AgentRunEventChunkSchema = z.object({
  kind: z.literal("event"),
  eventId: z.string().min(1).max(64).optional(),
  raw: z.unknown(),
  endOffset: z.number().int().nonnegative(),
});
export type AgentRunEventChunk = z.infer<typeof AgentRunEventChunkSchema>;

/**
 * Run finished. Status is the host's authoritative classification —
 * `cancelled` when the registry recorded a cancel before the exit, else
 * `succeeded`/`failed` based on the launcher's exit sentinel. Optional
 * metadata is what the host extracted from the NDJSON stream, so the web
 * side doesn't need to re-parse to format the finish-comment.
 */
export const AgentRunStatusChunkSchema = z.object({
  kind: z.literal("run_status"),
  status: z.enum(["succeeded", "failed", "cancelled"]),
  exitCode: z.number().int().nullable(),
  reason: z.enum(["sentinel", "process_gone"]),
  claudeSessionId: z.string().nullish(),
  lastAssistantText: z.string().nullish(),
  resultText: z.string().nullish(),
  stderr: z.string(),
});
export type AgentRunStatusChunk = z.infer<typeof AgentRunStatusChunkSchema>;

export const AgentRunChunkSchema = z.discriminatedUnion("kind", [
  AgentRunEventChunkSchema,
  AgentRunStatusChunkSchema,
]);
export type AgentRunChunk = z.infer<typeof AgentRunChunkSchema>;

// ---- Host → web outbox ingest -----------------------------------------

/**
 * One event being shipped from the host's outbox to the web app for
 * Postgres persistence. Idempotent on `eventId`: a duplicate POST is a
 * no-op on the receiving side. seq + ndjsonOffset come straight from
 * the host's SQLite so web can use them as natural keys too.
 */
export const AgentEventIngestEntrySchema = z.object({
  eventId: z.string().min(1).max(64),
  sessionId: z.string().min(1).max(128),
  seq: z.number().int().nonnegative(),
  payload: z.unknown(),
  ndjsonOffset: z.number().int().nonnegative(),
  /** ms-epoch from the host's clock — kept as a number for timezone-free transport. */
  createdAt: z.number().int().nonnegative(),
});
export type AgentEventIngestEntry = z.infer<
  typeof AgentEventIngestEntrySchema
>;

export const AgentEventIngestRequestSchema = z.object({
  batch: z.array(AgentEventIngestEntrySchema).min(1).max(500),
});
export type AgentEventIngestRequest = z.infer<
  typeof AgentEventIngestRequestSchema
>;

export const AgentEventIngestResponseSchema = z.object({
  /**
   * Event ids the receiver will not ask for again — either inserted or
   * already present (deduped). The relay deletes these from its outbox.
   * Anything missing should be retried.
   */
  accepted: z.array(z.string().min(1).max(64)),
});
export type AgentEventIngestResponse = z.infer<
  typeof AgentEventIngestResponseSchema
>;

// ---- CLI transcript tail (VIBE-246) -----------------------------------

/**
 * Start a host-side tailer for an interactive `cli`-runtime session.
 * Unlike the SDK runtime (which the web drives via `agent.run` +
 * `agent-events` stream), a CLI session is a plain PTY the host spawned
 * via `process.start`; the host has no other handle on it. This tells
 * the host where to find claude's JSONL transcript so it can tail it,
 * map each assistant/user line into the `agent_events` store, and let
 * the existing outbox relay ship them to the web ingest endpoint — the
 * same durable path the SDK runtime uses. The web ingest side derives
 * run status + finalisation (issue comment, auto-commit) from the
 * relayed events, so no run_status flows over this channel.
 */
export const CliTailStartRequestSchema = z.object({
  sessionId: z.string().min(1).max(128),
  /**
   * Which interactive-CLI runtime this session runs — selects the
   * transcript adapter (`@vibe/cli-agents`). Optional on the wire so
   * pre-existing callers stay backward-compatible; absent means claude.
   */
  runtime: AgentRuntimeSchema.default("cli"),
  /**
   * The agent's own conversation id pinned at launch (claude `--session-id`).
   * Null for agents that mint their own id, discovered later from the
   * transcript (codex) — the adapter then watches a directory instead.
   */
  agentSessionId: z.string().min(1).max(128).nullable().default(null),
  /** Worktree the CLI runs in — encodes the transcript's project directory. */
  cwd: z.string().min(1),
  /** Provider config home (base CLAUDE_CONFIG_DIR / CODEX_HOME), or null for defaults. */
  configDir: z.string().nullable().default(null),
  /**
   * Per-session isolated config home the launch seeded (codex CODEX_HOME),
   * or null. Used by adapters whose transcript lives under a session-scoped
   * dir rather than a deterministic filename.
   */
  stateDir: z.string().nullable().default(null),
});
export type CliTailStartRequest = z.infer<typeof CliTailStartRequestSchema>;

export const CliTailStopRequestSchema = z.object({
  sessionId: z.string().min(1).max(128),
});
export type CliTailStopRequest = z.infer<typeof CliTailStopRequestSchema>;
