import {
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// Which coding agent a provider's models are for. Drives the Claude/Codex
// grouping in the AI Providers sidebar + list (VIBE-382). A provider serves
// one agent: claude reads claudeConfigDir, codex reads codexHome.
export const providerKindEnum = pgEnum("provider_kind", ["claude", "codex"]);

export const aiProviders = pgTable("ai_providers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  kind: providerKindEnum("kind").notNull().default("claude"),
  baseUrl: text("base_url"),
  claudeConfigDir: text("claude_config_dir"),
  // Base CODEX_HOME for codex-runtime agents (mirrors claudeConfigDir for
  // claude): holds auth.json/config.toml that per-session CODEX_HOMEs are
  // seeded from. Null → defaults to ~/.codex. (VIBE-374)
  codexHome: text("codex_home"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const providerModels = pgTable(
  "provider_models",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerId: uuid("provider_id")
      .notNull()
      .references(() => aiProviders.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    displayName: text("display_name").notNull(),
    contextWindow: integer("context_window").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    uniqProviderName: unique("provider_models_provider_id_name_unique").on(
      t.providerId,
      t.name,
    ),
  }),
);

export type AiProvider = typeof aiProviders.$inferSelect;
export type NewAiProvider = typeof aiProviders.$inferInsert;
export type ProviderModel = typeof providerModels.$inferSelect;
export type NewProviderModel = typeof providerModels.$inferInsert;
