import { pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { issueTypes } from "./issue-types";
import { projects } from "./projects";

export const issueStatusEnum = pgEnum("issue_status", [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "cancelled",
]);

export const issuePriorityEnum = pgEnum("issue_priority", [
  "no_priority",
  "urgent",
  "high",
  "medium",
  "low",
]);

// Discriminator between regular work-item issues and chat-style
// conversations that live in the project's chat tab. Distinct from
// `typeId` (which categorises issues against the per-project
// `issue_types` taxonomy).
export const issueKindEnum = pgEnum("issue_kind", ["issue", "conversation"]);

export const issues = pgTable("issues", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  // Jira-style issue key, e.g. "ABC-1". Allocated at insert time from
  // the parent project's key + an atomically-incremented sequence number,
  // so it is globally unique on its own.
  key: text("key").notNull().unique(),
  title: text("title").notNull(),
  description: text("description"),
  kind: issueKindEnum("kind").notNull().default("issue"),
  status: issueStatusEnum("status").notNull().default("backlog"),
  priority: issuePriorityEnum("priority").notNull().default("no_priority"),
  typeId: uuid("type_id").references(() => issueTypes.id, {
    onDelete: "set null",
  }),
  prUrl: text("pr_url"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Issue = typeof issues.$inferSelect;
export type NewIssue = typeof issues.$inferInsert;
