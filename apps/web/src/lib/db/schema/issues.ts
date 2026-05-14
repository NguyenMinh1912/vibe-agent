import {
  type AnyPgColumn,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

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

// Tracks an async `gh pr create` job kicked off from the UI. The actual
// push + PR creation happens on a background promise so the request
// returns immediately; consumers watch `prCreationStatus` (and the live
// `issue.updated` stream) to know when the URL is ready.
export const prCreationStatusEnum = pgEnum("pr_creation_status", [
  "idle",
  "pending",
  "failed",
]);

export const issues = pgTable(
  "issues",
  {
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
    // Self-reference for sub-issues. `set null` so deleting a parent
    // promotes its children to top-level rather than silently wiping
    // their work; the app re-fetches the orphans on the next refresh.
    parentIssueId: uuid("parent_issue_id").references(
      (): AnyPgColumn => issues.id,
      { onDelete: "set null" },
    ),
    prUrl: text("pr_url"),
    prCreationStatus: prCreationStatusEnum("pr_creation_status")
      .notNull()
      .default("idle"),
    prCreationError: text("pr_creation_error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("issues_parent_issue_id_idx").on(t.parentIssueId)],
);

export type Issue = typeof issues.$inferSelect;
export type NewIssue = typeof issues.$inferInsert;
