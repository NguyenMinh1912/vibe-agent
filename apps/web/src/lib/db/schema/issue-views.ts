import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { projects } from "./projects";

// Saved JQL-style filter for the project's issue list. Each project owns a
// set of views (Linear-style "All issues / Active / Backlog / …") that the
// UI exposes as tabs above the issues table.
export const issueViews = pgTable(
  "issue_views",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // JQL-style query string consumed by `compileIssueQuery`. Empty string
    // means "no filter" (i.e. show every issue in the project).
    jql: text("jql").notNull().default(""),
    // Display order within the project. Lower = earlier in the tab strip.
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("issue_views_project_id_idx").on(t.projectId)],
);

export type IssueView = typeof issueViews.$inferSelect;
export type NewIssueView = typeof issueViews.$inferInsert;
