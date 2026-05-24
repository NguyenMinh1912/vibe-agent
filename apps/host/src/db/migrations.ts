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
  {
    id: 2,
    name: "cicd_runtime",
    sql: `
      CREATE TABLE cicd_run_state (
        run_id           TEXT PRIMARY KEY,
        workflow_name    TEXT NOT NULL,
        worktree_path    TEXT,
        repo_path        TEXT NOT NULL,
        base_branch      TEXT NOT NULL,
        status           TEXT NOT NULL,
        exit_code        INTEGER,
        files_changed    INTEGER,
        commit_sha       TEXT,
        started_at       INTEGER,
        finished_at      INTEGER,
        cancel_requested INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE cicd_step_state (
        step_run_id       TEXT PRIMARY KEY,
        run_id            TEXT NOT NULL REFERENCES cicd_run_state(run_id) ON DELETE CASCADE,
        step_index        INTEGER NOT NULL,
        type              TEXT NOT NULL,
        name              TEXT NOT NULL,
        status            TEXT NOT NULL,
        exit_code         INTEGER,
        tmux_session_name TEXT,
        log_path          TEXT,
        log_offset        INTEGER NOT NULL DEFAULT 0,
        started_at        INTEGER,
        finished_at       INTEGER,
        step_json         TEXT NOT NULL,
        UNIQUE (run_id, step_index)
      );

      CREATE TABLE cicd_event_outbox (
        event_id     TEXT PRIMARY KEY,
        run_id       TEXT NOT NULL,
        seq          INTEGER NOT NULL,
        payload      TEXT NOT NULL,
        created_at   INTEGER NOT NULL,
        attempts     INTEGER NOT NULL DEFAULT 0,
        next_attempt INTEGER NOT NULL,
        last_error   TEXT,
        UNIQUE (run_id, seq)
      );
      CREATE INDEX idx_cicd_outbox_due ON cicd_event_outbox(next_attempt);
    `,
  },
  {
    id: 3,
    name: "cicd_run_state_next_seq",
    // Per-run monotonic seq counter for the outbox. Bumped inside the
    // same SQLite transaction that inserts the outbox row, so the seq
    // survives an outbox row being deleted after delivery (we can't
    // compute MAX(seq) from cicd_event_outbox alone — rows are pruned
    // as soon as web ACKs them).
    sql: `
      ALTER TABLE cicd_run_state ADD COLUMN next_seq INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    id: 4,
    name: "rename_run_state_tmux_name_to_process_name",
    // Align run_state.tmux_name with the post-VIBE-188 process-name
    // vocabulary used everywhere else (sessions.process_name on the
    // web side, ProcessHost in apps/host). The column is a
    // human-readable label only — nothing on disk references the old
    // name path beyond the row itself.
    sql: `
      ALTER TABLE run_state RENAME COLUMN tmux_name TO process_name;
    `,
  },
  {
    id: 5,
    name: "rename_cicd_step_state_tmux_session_name_to_process_name",
    sql: `
      ALTER TABLE cicd_step_state RENAME COLUMN tmux_session_name TO process_name;
    `,
  },
  {
    id: 6,
    name: "cicd_step_state_phase",
    // Phase: 'main' (DAG step) or 'post' (always-runs cleanup hook).
    // Default 'main' keeps existing rows untouched. Post-phase failures
    // don't change the run's terminal status — the run-controller
    // schedules post steps after the main DAG finalises.
    sql: `
      ALTER TABLE cicd_step_state ADD COLUMN phase TEXT NOT NULL DEFAULT 'main';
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
