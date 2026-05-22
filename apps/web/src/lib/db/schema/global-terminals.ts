import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { hosts } from "./hosts";
import { projects } from "./projects";
import { users } from "./users";

// Persistent record of a global terminal tab. The actual interactive
// process lives in the ProcessHost on the server; this row exists so the
// tab survives page refreshes and is visible from any device for its
// owning user. The ProcessHost registry is in-memory only, so a server
// restart marks every previously-running terminal as terminated — the
// row stays but reopening the tab spawns a fresh process.
export const globalTerminals = pgTable(
  "global_terminals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    // Stable identifier for the underlying ProcessHost handle. Unique
    // across rows so concurrent terminals can't collide in the registry.
    // Pre-VIBE-188 this column was named `tmux_name` and held a tmux
    // session name; renamed in migration 0055.
    processName: text("process_name").notNull().unique(),
    cwd: text("cwd").notNull(),
    // When set, this terminal is the project preview tab for the given
    // project — running the project's preview script in its repoPath. At
    // most one such terminal exists per (user, project), enforced by the
    // partial unique index below.
    previewProjectId: uuid("preview_project_id").references(
      () => projects.id,
      { onDelete: "cascade" },
    ),
    // The host whose tmux is running this terminal's interactive
    // process. Null for terminals created before VIBE-87 (legacy
    // single-host installs) — those continue to attach via the
    // in-process HostClient.
    hostId: uuid("host_id").references(() => hosts.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index("global_terminals_user_id_idx").on(table.userId),
    previewIdx: uniqueIndex(
      "global_terminals_user_preview_project_idx",
    ).on(table.userId, table.previewProjectId),
  }),
);

export type GlobalTerminal = typeof globalTerminals.$inferSelect;
export type NewGlobalTerminal = typeof globalTerminals.$inferInsert;
