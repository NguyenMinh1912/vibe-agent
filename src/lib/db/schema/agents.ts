import { pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { aiProviders } from "./ai-providers";

export const agentExecutionModeEnum = pgEnum("agent_execution_mode", [
  "plan",
  "execute",
  "ask",
]);

export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  aiProviderId: uuid("ai_provider_id")
    .notNull()
    .references(() => aiProviders.id, { onDelete: "restrict" }),
  model: text("model").notNull(),
  executionMode: agentExecutionModeEnum("execution_mode").notNull(),
  promptTemplate: text("prompt_template").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Agent = typeof agents.$inferSelect;
export type NewAgent = typeof agents.$inferInsert;
