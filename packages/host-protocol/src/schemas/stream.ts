import { z } from "zod";

/**
 * WS-multiplexed streaming protocol between the web app and the host
 * service. One TCP connection per process pair carries any number of
 * concurrent subscriptions, identified by client-chosen `id`.
 *
 * The set of `kind`s grows as more streaming sources move into the host
 * (session terminal output, agent events, global terminal output). Each
 * kind carries its own `params` shape and `payload` shape.
 */
export const STREAM_KINDS = [
  /** Demo / smoke-test stream — emits N synthetic chunks then `end`. */
  "echo",
  /** SSE for `/api/v1/sessions/[id]/stream` — base64 terminal bytes. */
  "session-output",
  /**
   * High-level agent-run event stream. Multiplexes parsed NDJSON events
   * and a final `run_status` chunk for a single agent run, sourced off
   * the host runtime's per-session bus. See `AgentRunChunkSchema` for
   * the payload union. Web subscribes to this in place of `agent-output`
   * once the host owns the run lifecycle.
   */
  "agent-events",
  /** SSE for `/api/v1/global-terminal/[id]/stream` — base64 terminal bytes. */
  "terminal-output",
  /**
   * Parsed NDJSON line events from a headless agent run, plus a single
   * exit chunk on completion. Consumed by the web's AgentRunner; never
   * exposed directly to the browser.
   */
  "agent-output",
] as const;
export const StreamKindSchema = z.enum(STREAM_KINDS);
export type StreamKind = z.infer<typeof StreamKindSchema>;

// ---- Client → server -------------------------------------------------

export const SubscribeMessageSchema = z.object({
  type: z.literal("subscribe"),
  /** Client-chosen identifier; echoed in every server message for routing. */
  id: z.string().min(1).max(64),
  kind: StreamKindSchema,
  params: z.record(z.string(), z.unknown()).optional(),
});
export type SubscribeMessage = z.infer<typeof SubscribeMessageSchema>;

export const UnsubscribeMessageSchema = z.object({
  type: z.literal("unsubscribe"),
  id: z.string().min(1),
});
export type UnsubscribeMessage = z.infer<typeof UnsubscribeMessageSchema>;

export const ClientMessageSchema = z.discriminatedUnion("type", [
  SubscribeMessageSchema,
  UnsubscribeMessageSchema,
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ---- Server → client -------------------------------------------------

export const ChunkMessageSchema = z.object({
  type: z.literal("chunk"),
  id: z.string(),
  /**
   * Kind-specific payload. For binary streams (session/terminal output)
   * this is a base64 string; for event streams it's a JSON object.
   */
  payload: z.unknown(),
});
export type ChunkMessage = z.infer<typeof ChunkMessageSchema>;

export const EndMessageSchema = z.object({
  type: z.literal("end"),
  id: z.string(),
  reason: z.string().optional(),
});
export type EndMessage = z.infer<typeof EndMessageSchema>;

export const StreamErrorMessageSchema = z.object({
  type: z.literal("error"),
  id: z.string(),
  code: z.string(),
  message: z.string(),
});
export type StreamErrorMessage = z.infer<typeof StreamErrorMessageSchema>;

export const ServerMessageSchema = z.discriminatedUnion("type", [
  ChunkMessageSchema,
  EndMessageSchema,
  StreamErrorMessageSchema,
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;
