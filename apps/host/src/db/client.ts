import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

import Database from "better-sqlite3";

import { runMigrations } from "./migrations";

let cached: Database.Database | null = null;

export function resolveDbPath(): string {
  const raw = process.env.HOST_DB_PATH?.trim();
  if (!raw) return resolve(process.cwd(), "data/host.db");
  return isAbsolute(raw) ? raw : resolve(process.cwd(), raw);
}

// Open (or create) the host's SQLite database, apply pragmas tuned for a
// single-writer service running adjacent to its file, and run any pending
// migrations. Idempotent — safe to call once at boot. Crashes on failure
// because there is no recovery path: without the DB, the host cannot
// safely persist agent events.
export function openHostDb(): Database.Database {
  if (cached) return cached;

  const path = resolveDbPath();
  mkdirSync(dirname(path), { recursive: true });

  const db = new Database(path);
  // WAL gives us concurrent readers + a single writer without lock storms,
  // which matches the "runner writes, relay reads" access pattern.
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  // Wait up to 5s on a busy lock instead of throwing immediately. The
  // outbox relay and the runner can briefly contend during a burst.
  db.pragma("busy_timeout = 5000");

  const { applied } = runMigrations(db);
  if (applied.length > 0) {
    console.log(
      `[host] applied ${applied.length} migration(s): ${applied.join(", ")}`,
    );
  }

  cached = db;
  return db;
}

export function closeHostDb(): void {
  if (!cached) return;
  cached.close();
  cached = null;
}

export function getHostDb(): Database.Database {
  if (!cached) {
    throw new Error(
      "Host DB has not been opened — call openHostDb() during bootstrap",
    );
  }
  return cached;
}
