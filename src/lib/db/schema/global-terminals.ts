import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { users } from "./users";

// Persistent record of a global terminal tab. The actual interactive process
// lives in tmux on the server; this row exists so the tab survives page
// refreshes and is visible from any device for its owning user. The in-memory
// cache in `src/server/terminal/global-terminal.ts` is rebuilt from these
// rows on demand after a server restart.
export const globalTerminals = pgTable(
  "global_terminals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    // Name of the underlying tmux session. Stable for the lifetime of the row
    // so we can reattach across server restarts (and recreate the tmux
    // session under the same name if it was killed).
    tmuxName: text("tmux_name").notNull().unique(),
    cwd: text("cwd").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index("global_terminals_user_id_idx").on(table.userId),
  }),
);

export type GlobalTerminal = typeof globalTerminals.$inferSelect;
export type NewGlobalTerminal = typeof globalTerminals.$inferInsert;
