import { sql } from "drizzle-orm";
import {
  boolean,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { agents } from "./agents";
import { users } from "./users";

// User-configured 3rd-party MCP servers. Tools from enabled rows are
// multiplexed through the vibe MCP endpoint with `<slug>__<toolName>`
// prefixing — see src/server/mcp/tools/index.ts. Upstream tool
// definitions are NOT cached here; we hit each server live (with a
// short in-memory TTL) so changes are reflected without a redeploy.
export const mcpServers = pgTable("mcp_servers", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerUserId: uuid("owner_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  // Display name shown in the UI.
  name: text("name").notNull(),
  // URL-safe identifier used to prefix tool names in the merged
  // listTools output. Globally unique and immutable once created.
  // Regex: ^[a-z][a-z0-9-]{1,32}$ (enforced in the service layer).
  slug: text("slug").notNull().unique(),
  description: text("description"),
  // HTTP transport only for v1. Outbound requests target this URL.
  url: text("url").notNull(),
  // Auth/custom headers — stored encrypted at rest (AES-GCM, key from
  // MCP_SECRET_KEY). The jsonb cell holds the encrypted payload as
  // { iv, tag, ciphertext } so we don't need a separate column.
  headersEncrypted: jsonb("headers_encrypted"),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type McpServer = typeof mcpServers.$inferSelect;
export type NewMcpServer = typeof mcpServers.$inferInsert;

// Per-agent enablement + tool allowlist for a given MCP server. Empty
// `allowedTools` means "no tools from this server are exposed" (the
// row exists only because the user is mid-configuration). To grant
// every tool, the UI writes the full upstream list at save time.
export const agentsMcpServers = pgTable(
  "agents_mcp_servers",
  {
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => mcpServers.id, { onDelete: "cascade" }),
    allowedTools: text("allowed_tools")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.agentId, t.serverId] }),
  }),
);

export type AgentMcpServer = typeof agentsMcpServers.$inferSelect;
export type NewAgentMcpServer = typeof agentsMcpServers.$inferInsert;
