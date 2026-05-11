import {
  bigint,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { agents } from "./agents";
import { hosts } from "./hosts";
import { issues } from "./issues";

export const sessionStatusEnum = pgEnum("session_status", [
  "pending",
  "running",
  "stopped",
  "done",
]);

export const agentRunStatusEnum = pgEnum("agent_run_status", [
  "idle",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);

export const sessionKindEnum = pgEnum("session_kind", ["agent", "preview"]);

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  issueId: uuid("issue_id")
    .notNull()
    .references(() => issues.id, { onDelete: "cascade" }),
  kind: sessionKindEnum("kind").notNull().default("agent"),
  worktreePath: text("worktree_path"),
  branchName: text("branch_name"),
  tmuxSessionName: text("tmux_session_name"),
  status: sessionStatusEnum("status").notNull().default("pending"),
  agentClaudeSessionId: text("agent_claude_session_id"),
  agentTmuxSessionName: text("agent_tmux_session_name"),
  // Bytes of /tmp/vibe-agent-<id>.ndjson already turned into stored
  // events. Used to skip already-processed lines when the runner
  // re-attaches after a Next.js restart.
  agentNdjsonOffset: bigint("agent_ndjson_offset", { mode: "number" })
    .notNull()
    .default(0),
  agentModel: text("agent_model"),
  agentMode: text("agent_mode"),
  agentRunStatus: agentRunStatusEnum("agent_run_status")
    .notNull()
    .default("idle"),
  // Latest in-progress todo extracted from the agent's TodoWrite stream.
  // Refreshed by the event store as the run emits new TodoWrite calls and
  // cleared when the run finalises so the issue list shows live progress.
  currentTask: text("current_task"),
  agentId: uuid("agent_id").references(() => agents.id, {
    onDelete: "set null",
  }),
  // Host that actually executes this session. Nullable so existing rows
  // and the in-process dev path (no registered host) keep working.
  hostId: uuid("host_id").references(() => hosts.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const sessionAgentEvents = pgTable(
  "session_agent_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    event: jsonb("event").notNull(),
    // Set by the host's outbox relay (or the WS dual-write path) to the
    // host-generated UUID. Lets `INSERT … ON CONFLICT (event_id)` dedupe
    // ingest so two delivery paths can coexist without producing
    // duplicate rows. Nullable for legacy events written before Phase D.
    eventId: text("event_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("session_agent_events_event_id_unique").on(table.eventId),
    uniqueIndex("session_agent_events_session_seq_unique").on(
      table.sessionId,
      table.seq,
    ),
  ],
);

export type SessionAgentEvent = typeof sessionAgentEvents.$inferSelect;
export type NewSessionAgentEvent = typeof sessionAgentEvents.$inferInsert;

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
