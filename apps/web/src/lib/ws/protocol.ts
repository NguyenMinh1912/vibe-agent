import { z } from "zod";

import {
  AgentModeSchema,
  AgentModelSchema,
} from "@/lib/validations/session-schema";

import type { Session as AuthSession } from "@/server/auth/session";

/**
 * Browser ↔ apps/web multiplexed WebSocket protocol.
 *
 * One TCP connection per browser tab carries:
 *   - any number of long-lived subscriptions (kind + params)
 *   - request/response RPCs (action + params)
 *
 * Replaces the per-stream SSE routes and per-input POST routes; the goal
 * is to escape the browser HTTP/1.1 6-per-origin connection cap.
 *
 * Modeled on @vibe/host-protocol (server↔host) but adds `request` /
 * `response` so terminal stdin and agent prompts can ride the same socket.
 */

export const PROTOCOL_VERSION = "1.0.0";

// ---- Identity / context ---------------------------------------------------

export type Session = AuthSession;

// ---- Stream kinds ---------------------------------------------------------

export const STREAM_KINDS = [
  "project-issues",
  "issue-sessions",
  "issue-comments",
  "issue-docs",
  "session-agent-events",
  "session-terminal-output",
  "global-terminal-output",
  "user-notifications",
] as const;
export const StreamKindSchema = z.enum(STREAM_KINDS);
export type StreamKind = z.infer<typeof StreamKindSchema>;

// Per-kind params schemas. Kept here so both the server (validation) and
// the client (typed subscribe()) speak the same shape.
export const StreamParamsSchema = {
  "project-issues": z.object({ projectId: z.string().min(1) }),
  "issue-sessions": z.object({ issueId: z.string().min(1) }),
  "issue-comments": z.object({ issueId: z.string().min(1) }),
  "issue-docs": z.object({ issueId: z.string().min(1) }),
  "session-agent-events": z.object({ sessionId: z.string().min(1) }),
  "session-terminal-output": z.object({ sessionId: z.string().min(1) }),
  "global-terminal-output": z.object({ terminalId: z.string().min(1) }),
  // No params — the userId comes from the authenticated session so a
  // client can't subscribe to someone else's notifications.
  "user-notifications": z.object({}),
} as const;

export type StreamParams = {
  [K in StreamKind]: z.infer<(typeof StreamParamsSchema)[K]>;
};

// ---- Action kinds (request/response) --------------------------------------

export const ACTION_KINDS = [
  "session-terminal-input",
  "session-terminal-resize",
  "global-terminal-input",
  "global-terminal-resize",
  "agent-send-message",
  "agent-cancel-run",
] as const;
export const ActionKindSchema = z.enum(ACTION_KINDS);
export type ActionKind = z.infer<typeof ActionKindSchema>;

export const ActionParamsSchema = {
  "session-terminal-input": z.object({
    sessionId: z.string().min(1),
    data: z.string(),
  }),
  "session-terminal-resize": z.object({
    sessionId: z.string().min(1),
    cols: z.number().int().min(1).max(2000),
    rows: z.number().int().min(1).max(2000),
  }),
  "global-terminal-input": z.object({
    terminalId: z.string().min(1),
    data: z.string(),
  }),
  "global-terminal-resize": z.object({
    terminalId: z.string().min(1),
    cols: z.number().int().min(1).max(2000),
    rows: z.number().int().min(1).max(2000),
  }),
  "agent-send-message": z.object({
    sessionId: z.string().min(1),
    prompt: z.string().min(1),
    model: AgentModelSchema.optional(),
    mode: AgentModeSchema.optional(),
  }),
  "agent-cancel-run": z.object({ sessionId: z.string().min(1) }),
} as const;

export type ActionParams = {
  [K in ActionKind]: z.infer<(typeof ActionParamsSchema)[K]>;
};

// ---- Client → server ------------------------------------------------------

export const SubscribeMessageSchema = z.object({
  type: z.literal("subscribe"),
  id: z.string().min(1).max(64),
  kind: StreamKindSchema,
  params: z.record(z.string(), z.unknown()),
});
export type SubscribeMessage = z.infer<typeof SubscribeMessageSchema>;

export const UnsubscribeMessageSchema = z.object({
  type: z.literal("unsubscribe"),
  id: z.string().min(1),
});
export type UnsubscribeMessage = z.infer<typeof UnsubscribeMessageSchema>;

export const RequestMessageSchema = z.object({
  type: z.literal("request"),
  id: z.string().min(1).max(64),
  action: ActionKindSchema,
  params: z.record(z.string(), z.unknown()),
});
export type RequestMessage = z.infer<typeof RequestMessageSchema>;

export const ClientMessageSchema = z.discriminatedUnion("type", [
  SubscribeMessageSchema,
  UnsubscribeMessageSchema,
  RequestMessageSchema,
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ---- Server → client ------------------------------------------------------

export const ReadyMessageSchema = z.object({
  type: z.literal("ready"),
  protocolVersion: z.string(),
});
export type ReadyMessage = z.infer<typeof ReadyMessageSchema>;

export const EventMessageSchema = z.object({
  type: z.literal("event"),
  id: z.string(),
  payload: z.unknown(),
});
export type EventMessage = z.infer<typeof EventMessageSchema>;

export const EndMessageSchema = z.object({
  type: z.literal("end"),
  id: z.string(),
  reason: z.string().optional(),
});
export type EndMessage = z.infer<typeof EndMessageSchema>;

export const ResponseOkSchema = z.object({
  type: z.literal("response"),
  id: z.string(),
  ok: z.literal(true),
  data: z.unknown().optional(),
});

export const ResponseErrSchema = z.object({
  type: z.literal("response"),
  id: z.string(),
  ok: z.literal(false),
  error: z.object({ code: z.string(), message: z.string() }),
});

export const ResponseMessageSchema = z.discriminatedUnion("ok", [
  ResponseOkSchema,
  ResponseErrSchema,
]);
export type ResponseMessage = z.infer<typeof ResponseMessageSchema>;

// `z.union` instead of `z.discriminatedUnion("type", ...)` because both
// response variants share `type: "response"` and a discriminated union
// rejects duplicate discriminator values. Cost is negligible — the parent
// only ever has 4 candidate shapes to try in order.
export const ServerMessageSchema = z.union([
  ReadyMessageSchema,
  EventMessageSchema,
  EndMessageSchema,
  ResponseMessageSchema,
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;
