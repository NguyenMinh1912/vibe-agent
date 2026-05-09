import type Database from "better-sqlite3";

type Migration = {
  id: number;
  name: string;
  sql: string;
};

// Inline migrations keep us free of "where do my .sql files live at runtime"
// questions in dev (tsx) and in any future build target. Append-only — never
// edit a past migration. Bump the id to add the next one.
const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: "initial",
    sql: `
      CREATE TABLE agent_events (
        event_id      TEXT PRIMARY KEY,
        session_id    TEXT NOT NULL,
        seq           INTEGER NOT NULL,
        payload       TEXT NOT NULL,
        ndjson_offset INTEGER NOT NULL,
        created_at    INTEGER NOT NULL,
        UNIQUE (session_id, seq)
      );

      CREATE TABLE event_outbox (
        event_id     TEXT PRIMARY KEY REFERENCES agent_events(event_id) ON DELETE CASCADE,
        session_id   TEXT NOT NULL,
        attempts     INTEGER NOT NULL DEFAULT 0,
        next_attempt INTEGER NOT NULL,
        last_error   TEXT
      );
      CREATE INDEX idx_outbox_due ON event_outbox(next_attempt);

      CREATE TABLE run_state (
        session_id        TEXT PRIMARY KEY,
        tmux_name         TEXT NOT NULL,
        status            TEXT NOT NULL,
        claude_session_id TEXT,
        ndjson_offset     INTEGER NOT NULL DEFAULT 0,
        exit_code         INTEGER,
        started_at        INTEGER NOT NULL,
        finished_at       INTEGER
      );
    `,
  },
];

export function runMigrations(db: Database.Database): {
  applied: number[];
} {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const existing = new Set(
    db
      .prepare<unknown[], { id: number }>("SELECT id FROM schema_migrations")
      .all()
      .map((row) => row.id),
  );

  const applied: number[] = [];
  const insert = db.prepare(
    "INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)",
  );

  for (const migration of MIGRATIONS) {
    if (existing.has(migration.id)) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      insert.run(migration.id, migration.name, Date.now());
    })();
    applied.push(migration.id);
  }

  return { applied };
}
