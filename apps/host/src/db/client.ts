import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

import { createLogger } from "../lib/log";
import { runMigrations } from "./migrations";
import { openSqlite, type HostDatabase } from "./sqlite";

const log = createLogger("db");

let cached: HostDatabase | null = null;
let cachedPath: string | null = null;

/**
 * Resolves the SQLite path from `HOST_DB_PATH` (or default). Kept as a
 * named export for callers that need the path before the DB has been
 * opened; prefer threading the path through `HostConfig` for new code.
 */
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
export function openHostDb(path?: string): HostDatabase {
  if (cached) return cached;

  const dbPath = path ?? resolveDbPath();
  mkdirSync(dirname(dbPath), { recursive: true });

  const db = openSqlite(dbPath);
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
    log.info("applied migrations", { count: applied.length, ids: applied.join(",") });
  }

  cached = db;
  cachedPath = dbPath;
  return db;
}

export function closeHostDb(): void {
  if (!cached) return;
  cached.close();
  cached = null;
  cachedPath = null;
}

export function getHostDb(): HostDatabase {
  if (!cached) {
    throw new Error(
      "Host DB has not been opened — call openHostDb() during bootstrap",
    );
  }
  return cached;
}

/** Where the currently-open DB lives, or null when the DB is closed. */
export function getOpenDbPath(): string | null {
  return cachedPath;
}
