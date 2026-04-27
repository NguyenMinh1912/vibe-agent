import { pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const agentExecutionModeEnum = pgEnum("agent_execution_mode", [
  "plan",
  "execute",
  "ask",
]);

export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  model: text("model").notNull(),
  executionMode: agentExecutionModeEnum("execution_mode").notNull(),
  promptTemplate: text("prompt_template").notNull(),
  claudeConfigDir: text("claude_config_dir"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Agent = typeof agents.$inferSelect;
export type NewAgent = typeof agents.$inferInsert;
