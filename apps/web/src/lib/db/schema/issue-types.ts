import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { projects } from "./projects";

export const issueTypes = pgTable("issue_types", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color").notNull().default("#6B7280"),
  icon: text("icon"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type IssueType = typeof issueTypes.$inferSelect;
export type NewIssueType = typeof issueTypes.$inferInsert;
