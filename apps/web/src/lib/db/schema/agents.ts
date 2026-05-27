import { sql } from "drizzle-orm";
import { pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { aiProviders } from "./ai-providers";
import { apiKeys } from "./api-keys";

export const agentExecutionModeEnum = pgEnum("agent_execution_mode", [
  "plan",
  "execute",
  "ask",
]);

// Which coding-agent runtime a session for this agent runs under:
//   "sdk" — headless Claude Agent SDK query() loop (the default).
//   "cli" — the interactive `claude` TUI inside the session's PTY.
// See docs Plan (VIBE-243). New values append here as more agents land.
export const agentRuntimeEnum = pgEnum("agent_runtime", ["sdk", "cli"]);

// The claude CLI --permission-mode values. Only meaningful for cli-runtime
// agents; ignored by the SDK runtime.
export const cliPermissionModeEnum = pgEnum("cli_permission_mode", [
  "acceptEdits",
  "auto",
  "bypassPermissions",
  "default",
  "dontAsk",
  "plan",
]);

export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  icon: text("icon"),
  aiProviderId: uuid("ai_provider_id")
    .notNull()
    .references(() => aiProviders.id, { onDelete: "restrict" }),
  model: text("model").notNull(),
  executionMode: agentExecutionModeEnum("execution_mode").notNull(),
  // Coding-agent runtime this agent runs under. Defaults to the headless
  // SDK so existing rows and the create flow keep today's behavior.
  runtime: agentRuntimeEnum("runtime").notNull().default("sdk"),
  // The claude CLI --permission-mode passed at launch. Only used when
  // runtime = "cli"; null falls back to the mode derived from executionMode.
  cliPermissionMode: cliPermissionModeEnum("cli_permission_mode"),
  promptTemplate: text("prompt_template").notNull(),
  // Appended to Claude Code's default system prompt via
  // `--append-system-prompt`. Same `{{variable}}` substitution as
  // promptTemplate. Null/empty means no flag is passed.
  systemPromptTemplate: text("system_prompt_template"),
  // MCP allowlist: tool names the agent's bearer token may call. Empty
  // array (= MCP not installed) means the agent has no MCP access.
  mcpAllowedTools: text("mcp_allowed_tools")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  // FK to the api_keys row that backs the agent's MCP access. Null when
  // MCP is not installed. On revoke we set the api_key's revokedAt and
  // null this column out.
  mcpApiKeyId: uuid("mcp_api_key_id").references(() => apiKeys.id, {
    onDelete: "set null",
  }),
  // Plaintext bearer token rendered into the spawned claude CLI's
  // .mcp.json at run time. Stored unhashed because the launcher needs to
  // present it back to its own MCP endpoint; the api_keys row still owns
  // the canonical hash + revocation. Cleared on uninstall.
  mcpToken: text("mcp_token"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Agent = typeof agents.$inferSelect;
export type NewAgent = typeof agents.$inferInsert;

export const agentTemplates = pgTable("agent_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  agentId: uuid("agent_id")
    .notNull()
    .references(() => agents.id, { onDelete: "cascade" }),
  // Slug-like keyword matched after @agent-name in comments (e.g. "build", "review").
  name: text("name").notNull(),
  promptTemplate: text("prompt_template").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type AgentTemplate = typeof agentTemplates.$inferSelect;
export type NewAgentTemplate = typeof agentTemplates.$inferInsert;

// Predefined agent configuration templates that users can select when
// creating a new agent to pre-fill name, model, prompt, and MCP tools.
export const agentConfigTemplates = pgTable("agent_config_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  promptTemplate: text("prompt_template").notNull().default(""),
  model: text("model").notNull(),
  mcpAllowedTools: text("mcp_allowed_tools")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type AgentConfigTemplate = typeof agentConfigTemplates.$inferSelect;
export type NewAgentConfigTemplate = typeof agentConfigTemplates.$inferInsert;
