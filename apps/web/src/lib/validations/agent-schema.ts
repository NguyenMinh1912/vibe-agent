import { z } from "zod";

import { PaginationSchema } from "./common";

export const AgentExecutionModeSchema = z.enum(["plan", "execute", "ask"]);
export type AgentExecutionMode = z.infer<typeof AgentExecutionModeSchema>;

// Coding-agent runtime: "sdk" = headless Claude Agent SDK (default),
// "cli" = interactive `claude` TUI in the session PTY (VIBE-243),
// "codex" = interactive OpenAI `codex` TUI (VIBE-374).
export const AgentRuntimeSchema = z.enum(["sdk", "cli", "codex"]);
export type AgentRuntime = z.infer<typeof AgentRuntimeSchema>;

// The claude CLI --permission-mode values (VIBE-258). Only relevant for
// cli-runtime agents; the SDK runtime ignores it.
export const CliPermissionModeSchema = z.enum([
  "acceptEdits",
  "auto",
  "bypassPermissions",
  "default",
  "dontAsk",
  "plan",
]);
export type CliPermissionMode = z.infer<typeof CliPermissionModeSchema>;

// Tool name as accepted on the wire. The server validates each entry
// against the live MCP tool catalog; here we only enforce shape so a
// stray empty string can't sneak through.
const McpToolNameSchema = z
  .string()
  .trim()
  .min(1, { message: "Tool name is required" })
  .max(100);

export const McpAllowedToolsSchema = z.array(McpToolNameSchema).max(64);

// Keep agent descriptions short — they're a routing hint for an
// orchestrator, not a prompt. One or two sentences fits comfortably.
const DESCRIPTION_MAX = 500;

export const CreateAgentSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
  // Short blurb of what the agent is for; helps an orchestrator route
  // work to it. Optional, and clearable via null.
  description: z.string().trim().max(DESCRIPTION_MAX).nullable().optional(),
  icon: z.string().trim().max(10).nullable().optional(),
  aiProviderId: z
    .string()
    .uuid({ message: "Choose an AI provider" }),
  model: z
    .string()
    .trim()
    .min(1, { message: "Model is required" })
    .max(100),
  executionMode: AgentExecutionModeSchema,
  // Defaults to "sdk" server-side when omitted, preserving prior behavior.
  runtime: AgentRuntimeSchema.optional(),
  // Only used when runtime = "cli". Null/absent means derive from executionMode.
  cliPermissionMode: CliPermissionModeSchema.nullable().optional(),
  promptTemplate: z.string().trim().max(10_000).optional(),
  // Appended to Claude Code's default system prompt at session launch.
  // Supports the same `{{variable}}` substitution as promptTemplate.
  systemPromptTemplate: z.string().trim().max(10_000).nullable().optional(),
  // When non-empty, the server installs MCP for the new agent in the
  // same request: generates an api key, stores the allowlist, and the
  // returned DTO carries `mcp.enabled = true`.
  mcpAllowedTools: McpAllowedToolsSchema.optional(),
});
export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;

export const UpdateAgentSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(DESCRIPTION_MAX).nullable().optional(),
    icon: z.string().trim().max(10).nullable().optional(),
    aiProviderId: z.string().uuid().optional(),
    model: z.string().trim().min(1).max(100).optional(),
    executionMode: AgentExecutionModeSchema.optional(),
    runtime: AgentRuntimeSchema.optional(),
    cliPermissionMode: CliPermissionModeSchema.nullable().optional(),
    promptTemplate: z.string().trim().min(1).max(10_000).optional(),
    // Nullable so the UI can clear the field by sending null.
    systemPromptTemplate: z.string().trim().max(10_000).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateAgentInput = z.infer<typeof UpdateAgentSchema>;

export const McpInstallSchema = z.object({
  allowedTools: McpAllowedToolsSchema,
});
export type McpInstallInput = z.infer<typeof McpInstallSchema>;

export const ListAgentsQuerySchema = PaginationSchema;
export type ListAgentsQuery = z.infer<typeof ListAgentsQuerySchema>;

export const CloneAgentSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
});
export type CloneAgentInput = z.infer<typeof CloneAgentSchema>;

export type AgentMcpDTO = {
  enabled: boolean;
  allowedTools: string[];
  apiKeyPrefix: string | null;
};

export type AgentDTO = {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  aiProviderId: string;
  model: string;
  executionMode: AgentExecutionMode;
  runtime: AgentRuntime;
  cliPermissionMode: CliPermissionMode | null;
  promptTemplate: string;
  systemPromptTemplate: string | null;
  mcp: AgentMcpDTO;
  createdAt: string;
  updatedAt: string;
};

export type McpToolInfo = {
  name: string;
  description: string;
};

// Shape of the rendered mcp.json returned by GET /api/v1/agents/:id/mcp/config.
// The Authorization header carries the plaintext bearer token — handle with
// care on the client (only used for copy-to-clipboard).
export type RenderedMcpConfigDTO = {
  mcpServers: {
    vibe: {
      type: "http";
      url: string;
      headers: { Authorization: string };
    };
  };
};
