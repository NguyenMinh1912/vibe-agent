import { index, pgTable, timestamp, uuid, json, text } from "drizzle-orm/pg-core";

import { projects } from "./projects";

export const projectDocs = pgTable(
  "project_docs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    content: json("content"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    projectIdx: index("project_docs_project_id_idx").on(t.projectId),
  }),
);

export type ProjectDoc = typeof projectDocs.$inferSelect;
export type NewProjectDoc = typeof projectDocs.$inferInsert;
