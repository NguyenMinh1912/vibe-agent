import {
  type AnyPgColumn,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { agents } from "./agents";
import { issues } from "./issues";
import { sessions } from "./sessions";
import { users } from "./users";

export const commentActorTypeEnum = pgEnum("comment_actor_type", [
  "user",
  "agent",
]);

export const comments = pgTable("comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  issueId: uuid("issue_id")
    .notNull()
    .references(() => issues.id, { onDelete: "cascade" }),
  actorType: commentActorTypeEnum("actor_type").notNull().default("user"),
  authorId: uuid("author_id").references(() => users.id, {
    onDelete: "restrict",
  }),
  agentId: uuid("agent_id").references(() => agents.id, {
    onDelete: "set null",
  }),
  // Set when an agent run posts a comment, and copied onto user replies
  // to that comment so the API can forward the reply to the same Claude
  // Code session.
  sessionId: uuid("session_id").references(() => sessions.id, {
    onDelete: "set null",
  }),
  parentId: uuid("parent_id").references((): AnyPgColumn => comments.id, {
    onDelete: "cascade",
  }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Comment = typeof comments.$inferSelect;
export type NewComment = typeof comments.$inferInsert;
