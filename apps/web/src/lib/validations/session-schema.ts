import { z } from "zod";

import type { AgentRuntime } from "./agent-schema";

export const SessionStatusSchema = z.enum([
  "pending",
  "running",
  "stopped",
  "done",
]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const SessionKindSchema = z.enum(["agent", "preview"]);
export type SessionKind = z.infer<typeof SessionKindSchema>;

export const CreateSessionSchema = z.object({
  issueId: z.string().uuid(),
  kind: SessionKindSchema.optional(),
  agentId: z.string().uuid().optional(),
});
export type CreateSessionInput = z.infer<typeof CreateSessionSchema>;

export const ListSessionsQuerySchema = z.object({
  issueId: z.string().uuid(),
});
export type ListSessionsQuery = z.infer<typeof ListSessionsQuerySchema>;

export const SessionIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export const InputSchema = z.object({
  data: z.string().max(8192),
});
export type SessionInputPayload = z.infer<typeof InputSchema>;

// Models are now user-defined per AI provider, so this schema is just a
// shape constraint. The route layer is responsible for validating the model
// belongs to the agent's selected provider.
export const AgentModelSchema = z.string().trim().min(1).max(100);
export type AgentModel = z.infer<typeof AgentModelSchema>;

export const AgentModeSchema = z.enum(["plan", "auto-edit", "ask"]);
export type AgentMode = z.infer<typeof AgentModeSchema>;

export const AgentRunStatusSchema = z.enum([
  "idle",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export type AgentRunStatus = z.infer<typeof AgentRunStatusSchema>;

export const SendAgentMessageSchema = z.object({
  prompt: z.string().min(1).max(50_000),
  model: AgentModelSchema.optional(),
  mode: AgentModeSchema.optional(),
});
export type SendAgentMessageInput = z.infer<typeof SendAgentMessageSchema>;

export type SessionDTO = {
  id: string;
  issueId: string;
  kind: SessionKind;
  worktreePath: string | null;
  branchName: string | null;
  processName: string | null;
  status: SessionStatus;
  agentClaudeSessionId: string | null;
  agentModel: AgentModel | null;
  agentMode: AgentMode | null;
  // Snapshot of the agent's runtime ("sdk" | "cli") captured at session
  // creation. Defaults to "sdk" for sessions started without an agent.
  agentRuntime: AgentRuntime;
  agentRunStatus: AgentRunStatus;
  // Latest in-progress todo from the agent's TodoWrite stream — null when
  // the run isn't actively working on a tracked task.
  currentTask: string | null;
  agentId: string | null;
  // Display identity of the agent backing this session, resolved from the
  // agents table. Null when the session has no agent (e.g. plain shell) or
  // the agent has no custom icon. Used to label the live terminal card.
  agentName: string | null;
  agentIcon: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SessionWithIssueDTO = SessionDTO & {
  issueTitle: string;
  issueStatus: string;
  issueProjectId: string;
};

export type AgentEventDTO = {
  id: string;
  seq: number;
  event: unknown;
  createdAt: string;
};

// Query schema for the paginated agent-events endpoint. `limit` defaults
// to 10 (the default page size for the session-detail transcript) and
// `beforeSeq` is the cursor: omit it for the first page (newest events),
// pass the lowest seq currently rendered to fetch the next older page.
export const ListAgentEventsQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(100).default(10),
  beforeSeq: z.coerce.number().int().nonnegative().optional(),
});
export type ListAgentEventsQuery = z.infer<typeof ListAgentEventsQuerySchema>;

export type AgentEventsPageDTO = {
  events: AgentEventDTO[];
  hasMore: boolean;
  runStatus: AgentRunStatus;
};
