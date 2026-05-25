import { sql } from "drizzle-orm";
import {
  boolean,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { agents } from "./agents";
import { users } from "./users";

// User-configured 3rd-party MCP servers. Tools from enabled rows are
// multiplexed through the vibe MCP endpoint with `<slug>__<toolName>`
// prefixing — see src/server/mcp/tools/index.ts. Upstream tool
// definitions are NOT cached here; we hit each server live (with a
// short in-memory TTL) so changes are reflected without a redeploy.
export const mcpServers = pgTable(
  "mcp_servers",
  {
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
    // 'headers' (default, static headers blob) or 'oauth' (discovered OAuth
    // 2.1 + PKCE flow against the MCP server itself). Headers stay as the
    // fallback so existing rows keep working with no migration backfill.
    authKind: text("auth_kind").notNull().default("headers"),
    // Cached OAuth Authorization Server metadata discovered from the MCP
    // server's `/.well-known/oauth-protected-resource` chain. Stored so we
    // don't re-discover on every refresh. Shape:
    // { resourceMetadataUrl, authorizationServerUrl, authorizationEndpoint,
    //   tokenEndpoint, registrationEndpoint?, revocationEndpoint?,
    //   scopesSupported? }.
    oauthMetadata: jsonb("oauth_metadata"),
    // Dynamic Client Registration result (or operator-pasted client), AES-GCM
    // encrypted under MCP_SECRET_KEY. Shape: { clientId, clientSecret? }.
    oauthClientEncrypted: jsonb("oauth_client_encrypted"),
    // Encrypted access/refresh token bundle, same envelope as above. Shape:
    // { accessToken, refreshToken?, tokenType, scope?, expiresAt }.
    oauthTokensEncrypted: jsonb("oauth_tokens_encrypted"),
    oauthConnectedAt: timestamp("oauth_connected_at"),
    // Optional subject/email/login from the AS for display in the UI.
    oauthConnectedSubject: text("oauth_connected_subject"),
    // When this row was installed from a curated catalog template, the
    // stable template id (e.g. "linear"). NULL for custom-registered
    // servers. The partial unique index below limits each user to one
    // install per template.
    templateId: text("template_id"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    uniqueOwnerTemplate: uniqueIndex("mcp_servers_owner_template_uq")
      .on(t.ownerUserId, t.templateId)
      .where(sql`${t.templateId} IS NOT NULL`),
  }),
);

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
