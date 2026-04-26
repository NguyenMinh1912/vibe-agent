import { z } from "zod";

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

export const AgentModelSchema = z.enum([
  "claude-opus-4-7",
  "claude-sonnet-4-6",
  "claude-haiku-4-5",
]);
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
  tmuxSessionName: string | null;
  status: SessionStatus;
  agentClaudeSessionId: string | null;
  agentModel: AgentModel | null;
  agentMode: AgentMode | null;
  agentRunStatus: AgentRunStatus;
  agentId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AgentEventDTO = {
  id: string;
  seq: number;
  event: unknown;
  createdAt: string;
};

export type DiffFileStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "type-changed";

export type SessionDiffFileDTO = {
  path: string;
  oldPath: string | null;
  status: DiffFileStatus;
  additions: number;
  deletions: number;
  isBinary: boolean;
  patch: string;
};

export type SessionDiffDTO = {
  baseRef: string | null;
  files: SessionDiffFileDTO[];
};
