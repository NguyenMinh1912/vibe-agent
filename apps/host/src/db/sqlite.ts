import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";

/**
 * The host's SQLite layer runs on Node's built-in `node:sqlite`
 * (`DatabaseSync`) rather than the native `better-sqlite3` addon.
 *
 * `better-sqlite3` was the only dependency that needed either a prebuilt
 * binary downloaded from GitHub at install time or a C/C++ toolchain to
 * compile from source — which made `pnpm install` slow, noisy, and prone
 * to hard-failing on machines without python3/make/g++ (VIBE-350).
 * `node:sqlite` ships inside Node, so `pnpm install` no longer downloads
 * or compiles anything. The trade-off is a Node 22+ floor, which
 * `node:sqlite` requires.
 *
 * This module is a thin shim that re-exposes only the slice of the
 * better-sqlite3 API the repositories use (`prepare`/`run`/`get`/`all`,
 * `exec`, `pragma`, `transaction`, `close`) on top of `DatabaseSync`, so
 * the repositories didn't have to change.
 */

// `node:sqlite` is still flagged experimental and emits an
// `ExperimentalWarning` the first time it's loaded. Silence just that one
// warning (every other warning is preserved) before requiring the module,
// so the CLI's stderr stays clean no matter how it's launched — a shebang
// flag wouldn't cover `node dist/cli.js` (the Docker entrypoint) or tsx.
const sqlite: typeof import("node:sqlite") = (() => {
  const defaultWarningListeners = process.listeners("warning");
  process.removeAllListeners("warning");
  process.on("warning", (warning) => {
    if (
      warning.name === "ExperimentalWarning" &&
      /\bSQLite\b/i.test(warning.message)
    ) {
      return;
    }
    for (const listener of defaultWarningListeners) listener(warning);
  });
  return createRequire(import.meta.url)("node:sqlite");
})();

/** Result of a write statement — mirrors better-sqlite3's `RunResult`. */
export type RunResult = {
  changes: number | bigint;
  lastInsertRowid: number | bigint;
};

/**
 * Prepared statement, generic over its positional bind parameters and row
 * shape — matching the `prepare<BindParameters, Row>` calls in the repos.
 */
export interface Statement<
  BindParameters extends unknown[] = unknown[],
  Row = unknown,
> {
  run(...params: BindParameters): RunResult;
  get(...params: BindParameters): Row | undefined;
  all(...params: BindParameters): Row[];
}

/** The subset of the better-sqlite3 `Database` surface the host relies on. */
export interface HostDatabase {
  prepare<BindParameters extends unknown[] = unknown[], Row = unknown>(
    sql: string,
  ): Statement<BindParameters, Row>;
  exec(sql: string): void;
  /** Apply a PRAGMA, e.g. `pragma("journal_mode = WAL")`. */
  pragma(pragma: string): void;
  /**
   * Wrap `fn` so it runs inside a single transaction, committing on
   * success and rolling back if it throws. Returns a callable, like
   * better-sqlite3's `transaction()`. Not re-entrant — the host never
   * nests transactions.
   */
  transaction<Args extends unknown[], Result>(
    fn: (...args: Args) => Result,
  ): (...args: Args) => Result;
  close(): void;
}

class NodeSqliteDatabase implements HostDatabase {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new sqlite.DatabaseSync(path);
  }

  prepare<BindParameters extends unknown[] = unknown[], Row = unknown>(
    sql: string,
  ): Statement<BindParameters, Row> {
    return this.#db.prepare(sql) as unknown as Statement<BindParameters, Row>;
  }

  exec(sql: string): void {
    this.#db.exec(sql);
  }

  pragma(pragma: string): void {
    this.#db.exec(`PRAGMA ${pragma}`);
  }

  transaction<Args extends unknown[], Result>(
    fn: (...args: Args) => Result,
  ): (...args: Args) => Result {
    const db = this.#db;
    return (...args: Args): Result => {
      db.exec("BEGIN");
      try {
        const result = fn(...args);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    };
  }

  close(): void {
    this.#db.close();
  }
}

/** Open (or create) a SQLite database file backed by `node:sqlite`. */
export function openSqlite(path: string): HostDatabase {
  return new NodeSqliteDatabase(path);
}
