import { pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { issues } from "./issues";

export const sessionStatusEnum = pgEnum("session_status", [
  "pending",
  "running",
  "stopped",
  "done",
]);

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  issueId: uuid("issue_id")
    .notNull()
    .references(() => issues.id, { onDelete: "cascade" }),
  worktreePath: text("worktree_path"),
  branchName: text("branch_name"),
  tmuxSessionName: text("tmux_session_name"),
  status: sessionStatusEnum("status").notNull().default("pending"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const sessionLogs = pgTable("session_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: uuid("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  data: text("data").notNull(),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;
export type SessionLog = typeof sessionLogs.$inferSelect;
export type NewSessionLog = typeof sessionLogs.$inferInsert;
