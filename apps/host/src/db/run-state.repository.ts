import { getHostDb } from "./client";

/**
 * SQLite operations on `run_state`. Replaces the in-memory RunRegistry
 * so a host restart can rediscover live runs without help from web.
 */

export type RunStateRow = {
  sessionId: string;
  processName: string;
  status: "running" | "succeeded" | "failed" | "cancelled";
  claudeSessionId: string | null;
  ndjsonOffset: number;
  exitCode: number | null;
  startedAt: number;
  finishedAt: number | null;
};

export type RunStateUpsert = {
  sessionId: string;
  processName: string;
  ndjsonOffset?: number;
};

/**
 * Insert or update a run as `running`. Idempotent — repeat calls (e.g.
 * reattach during reconcile) won't reset finished_at or status.
 */
export function upsertRunningRun(input: RunStateUpsert): void {
  const db = getHostDb();
  const startedAt = Date.now();
  const offset = input.ndjsonOffset ?? 0;
  db.prepare(
    `INSERT INTO run_state
       (session_id, process_name, status, ndjson_offset, started_at)
     VALUES (?, ?, 'running', ?, ?)
     ON CONFLICT(session_id) DO UPDATE SET
       process_name = excluded.process_name,
       ndjson_offset = MAX(run_state.ndjson_offset, excluded.ndjson_offset)`,
  ).run(input.sessionId, input.processName, offset, startedAt);
}

export function setClaudeSessionId(
  sessionId: string,
  claudeSessionId: string,
): void {
  const db = getHostDb();
  db.prepare(
    `UPDATE run_state SET claude_session_id = ? WHERE session_id = ?`,
  ).run(claudeSessionId, sessionId);
}

export function markRunFinished(
  sessionId: string,
  status: "succeeded" | "failed" | "cancelled",
  exitCode: number | null,
): void {
  const db = getHostDb();
  db.prepare(
    `UPDATE run_state
        SET status = ?, exit_code = ?, finished_at = ?
      WHERE session_id = ?`,
  ).run(status, exitCode, Date.now(), sessionId);
}

export function getRunState(sessionId: string): RunStateRow | undefined {
  const db = getHostDb();
  const row = db
    .prepare<
      [string],
      {
        session_id: string;
        process_name: string;
        status: string;
        claude_session_id: string | null;
        ndjson_offset: number;
        exit_code: number | null;
        started_at: number;
        finished_at: number | null;
      }
    >("SELECT * FROM run_state WHERE session_id = ?")
    .get(sessionId);
  if (!row) return undefined;
  return {
    sessionId: row.session_id,
    processName: row.process_name,
    status: row.status as RunStateRow["status"],
    claudeSessionId: row.claude_session_id,
    ndjsonOffset: row.ndjson_offset,
    exitCode: row.exit_code,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export function listRunningRunStates(): RunStateRow[] {
  const db = getHostDb();
  const rows = db
    .prepare<
      unknown[],
      {
        session_id: string;
        process_name: string;
        status: string;
        claude_session_id: string | null;
        ndjson_offset: number;
        exit_code: number | null;
        started_at: number;
        finished_at: number | null;
      }
    >("SELECT * FROM run_state WHERE status = 'running' ORDER BY started_at ASC")
    .all();
  return rows.map((row) => ({
    sessionId: row.session_id,
    processName: row.process_name,
    status: row.status as RunStateRow["status"],
    claudeSessionId: row.claude_session_id,
    ndjsonOffset: row.ndjson_offset,
    exitCode: row.exit_code,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  }));
}
