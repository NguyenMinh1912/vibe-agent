import {
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { issues } from "./issues";
import { projects } from "./projects";

// User-defined groupings of issues within a project (Linear-style "cycles").
// Independent from the per-project taxonomy (`issue_types`) and the saved
// JQL filters (`issue_views`) — circles are explicit collections that the
// user maintains by adding/removing specific issues.
export const issueCircles = pgTable(
  "issue_circles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("issue_circles_project_id_idx").on(t.projectId)],
);

export type IssueCircle = typeof issueCircles.$inferSelect;
export type NewIssueCircle = typeof issueCircles.$inferInsert;

// Many-to-many between circles and issues. An issue may live in any number
// of circles; a circle may collect any number of issues.
export const issueCircleIssues = pgTable(
  "issue_circle_issues",
  {
    circleId: uuid("circle_id")
      .notNull()
      .references(() => issueCircles.id, { onDelete: "cascade" }),
    issueId: uuid("issue_id")
      .notNull()
      .references(() => issues.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.circleId, t.issueId] }),
    index("issue_circle_issues_issue_id_idx").on(t.issueId),
  ],
);

export type IssueCircleIssue = typeof issueCircleIssues.$inferSelect;
export type NewIssueCircleIssue = typeof issueCircleIssues.$inferInsert;
