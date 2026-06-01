import {
  type AnyPgColumn,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { agents } from "./agents";

export const documentTypeEnum = pgEnum("document_type", [
  "md",
  "json",
  "html",
]);

// What kind of resource a document is attached to. The document editor only
// renders markdown today, but the table is shaped so a doc can hang off a
// project, an issue, or another document (sub-pages) without schema churn.
//
// `agent_issue_docs` is an issue-scoped namespace reserved for the running
// agent's own context (linkId = issue id). It is kept separate from `issue`
// so agent context never shows up in the human-facing issue docs view.
export const documentLinkEntityEnum = pgEnum("document_link_entity", [
  "project",
  "issue",
  "document",
  "agent_issue_docs",
]);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: documentTypeEnum("type").notNull().default("md"),
    linkEntity: documentLinkEntityEnum("link_entity").notNull(),
    // Polymorphic FK paired with linkEntity. No DB-level reference because
    // it can point at projects, issues, or documents — enforce in app code.
    linkId: uuid("link_id").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => documents.id, {
      onDelete: "cascade",
    }),
    // Owning agent for per-agent private docs (e.g. agent_issue_docs). NULL
    // for shared docs (project/issue/document). Dropped with the agent so an
    // agent's private context doesn't outlive it.
    ownerAgentId: uuid("owner_agent_id").references(() => agents.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    content: text("content"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("documents_link_idx").on(t.linkEntity, t.linkId),
    index("documents_parent_id_idx").on(t.parentId),
    index("documents_owner_agent_id_idx").on(t.ownerAgentId),
  ],
);

export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;
