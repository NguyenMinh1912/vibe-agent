import { z } from "zod";

/**
 * Frames carried over the WebSocket the host agent opens to the web app.
 * One connection per registered host, multiplexes RPC calls (web → host)
 * plus status pushes (host → web) keyed by a client-chosen request id.
 *
 * Direction conventions:
 *   - "host → web" frames are sent by `apps/host` (the local agent).
 *   - "web → host" frames are sent by `apps/web` over the same socket.
 *
 * Authentication of the connection itself is done out-of-band via the
 * `Authorization: Bearer <apiKey>` header on the upgrade request — frames
 * never carry credentials.
 */

// ---- Stream frames (both directions) --------------------------------

/**
 * Web opens a server-pushed subscription on the host. `kind` matches
 * the existing `StreamKind` set the host already implements for its
 * inbound WS (echo, terminal-output, agent-events). Each subscription
 * carries its own `id` (web-chosen) so multiple streams can multiplex
 * over the single agent link.
 */
export const AgentStreamOpenFrameSchema = z.object({
  type: z.literal("stream-open"),
  id: z.string().min(1).max(64),
  kind: z.string().min(1).max(64),
  params: z.record(z.string(), z.unknown()).optional(),
});
export type AgentStreamOpenFrame = z.infer<typeof AgentStreamOpenFrameSchema>;

/** Web tells the host to cancel a subscription. */
export const AgentStreamCloseFrameSchema = z.object({
  type: z.literal("stream-close"),
  id: z.string().min(1).max(64),
});
export type AgentStreamCloseFrame = z.infer<typeof AgentStreamCloseFrameSchema>;

/** Host pushes one chunk to web for an open subscription. */
export const AgentStreamChunkFrameSchema = z.object({
  type: z.literal("stream-chunk"),
  id: z.string(),
  payload: z.unknown(),
});
export type AgentStreamChunkFrame = z.infer<typeof AgentStreamChunkFrameSchema>;

/** Host closes a subscription cleanly (no more chunks). */
export const AgentStreamEndFrameSchema = z.object({
  type: z.literal("stream-end"),
  id: z.string(),
  reason: z.string().optional(),
});
export type AgentStreamEndFrame = z.infer<typeof AgentStreamEndFrameSchema>;

/** Host aborts a subscription with an error. */
export const AgentStreamErrorFrameSchema = z.object({
  type: z.literal("stream-error"),
  id: z.string(),
  code: z.string(),
  message: z.string(),
});
export type AgentStreamErrorFrame = z.infer<typeof AgentStreamErrorFrameSchema>;

// ---- Host → Web ------------------------------------------------------

/**
 * First frame the host sends on every (re)connect. Lets the web app pin
 * the protocol version, record host metadata for the UI, and reconcile
 * any sessions the host considers still-running before serving RPCs.
 */
export const AgentHelloFrameSchema = z.object({
  type: z.literal("hello"),
  protocolVersion: z.string(),
  clientInfo: z
    .object({
      hostname: z.string().optional(),
      platform: z.string().optional(),
      appVersion: z.string().optional(),
    })
    .optional(),
  /**
   * Session ids the host believes are still running with their last-known
   * status. Web reconciles against the DB on receipt. Empty array is fine
   * for a freshly-booted host with no live sessions.
   */
  runningSessions: z
    .array(
      z.object({
        sessionId: z.string(),
        status: z.string(),
      }),
    )
    .default([]),
});
export type AgentHelloFrame = z.infer<typeof AgentHelloFrameSchema>;

/**
 * Reply to a `rpc-call` frame from web. `ok: true` carries the typed
 * result; `ok: false` carries a structured error the web translates back
 * into `ApiError`.
 */
export const AgentRpcResultFrameSchema = z.discriminatedUnion("ok", [
  z.object({
    type: z.literal("rpc-result"),
    id: z.string(),
    ok: z.literal(true),
    result: z.unknown(),
  }),
  z.object({
    type: z.literal("rpc-result"),
    id: z.string(),
    ok: z.literal(false),
    error: z.object({
      code: z.string(),
      message: z.string(),
    }),
  }),
]);
export type AgentRpcResultFrame = z.infer<typeof AgentRpcResultFrameSchema>;

// `z.union` rather than `z.discriminatedUnion` because the two
// `AgentRpcResultFrameSchema` options share `type: "rpc-result"`
// (they're discriminated internally on `ok`). Zod 4 throws
// "Duplicate discriminator value" if we splat them into an outer
// `discriminatedUnion("type", …)`, and we don't want to flatten
// rpc-result into a single loose object since callers rely on the
// `ok`-narrowed shape. TS still narrows by `f.type` because every
// member has a literal discriminator.
export const AgentLinkServerFrameSchema = z.union([
  AgentHelloFrameSchema,
  ...AgentRpcResultFrameSchema.options,
  AgentStreamChunkFrameSchema,
  AgentStreamEndFrameSchema,
  AgentStreamErrorFrameSchema,
]);
export type AgentLinkServerFrame = z.infer<typeof AgentLinkServerFrameSchema>;

// ---- Web → Host ------------------------------------------------------

/**
 * Web invokes a method on the host. `method` is opaque to the protocol —
 * each method has its own request/response schemas defined elsewhere in
 * this package (e.g. `HealthResponseSchema`). The host validates `params`
 * against the method's input schema before dispatching.
 */
export const AgentRpcCallFrameSchema = z.object({
  type: z.literal("rpc-call"),
  /** Client-chosen identifier; echoed in the matching `rpc-result`. */
  id: z.string().min(1).max(64),
  method: z.string().min(1).max(128),
  params: z.unknown(),
});
export type AgentRpcCallFrame = z.infer<typeof AgentRpcCallFrameSchema>;

export const AgentLinkClientFrameSchema = z.discriminatedUnion("type", [
  AgentRpcCallFrameSchema,
  AgentStreamOpenFrameSchema,
  AgentStreamCloseFrameSchema,
]);
export type AgentLinkClientFrame = z.infer<typeof AgentLinkClientFrameSchema>;

// ---- WS close codes --------------------------------------------------

/** Token was rotated or host deleted; the host MUST NOT reconnect. */
export const AGENT_CLOSE_TOKEN_REVOKED = 4001;
/** Another connection authenticated with the same key; this one is stale. */
export const AGENT_CLOSE_SUPERSEDED = 4002;
/** Server heartbeat timed out. */
export const AGENT_CLOSE_TIMEOUT = 4003;
/** Server is shutting down. */
export const AGENT_CLOSE_GOING_AWAY = 4004;
