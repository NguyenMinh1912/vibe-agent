import { randomUUID } from "node:crypto";

import type {
  CicdEventEnvelope,
  CicdEventPayload,
  CicdRunStatus,
  CicdStepStatus,
} from "@vibe/host-protocol";

import { getHostDb } from "../db/client";

/**
 * SQLite operations on the host's `cicd_run_state` / `cicd_step_state` /
 * `cicd_event_outbox` triple. Every lifecycle transition wraps its row
 * update and the matching outbox row insert in a single transaction so
 * the outbox can't fall out of sync with local state.
 *
 * Mirrors the pattern in `apps/host/src/db/agent-events.repository.ts`,
 * adapted for the CI/CD shape: one run owns N steps, lifecycle events
 * are the parsed payloads (run_started/step_started/step_finished/
 * run_finished) rather than NDJSON lines, and we don't persist a
 * separate `cicd_events` table — the outbox row IS the event row until
 * the relay delivers it (after which only the per-run `next_seq` column
 * remembers the monotonic counter).
 */

export type CicdRunStateRow = {
  runId: string;
  workflowName: string;
  worktreePath: string | null;
  repoPath: string;
  baseBranch: string;
  status: CicdRunStatus;
  exitCode: number | null;
  filesChanged: number | null;
  commitSha: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  cancelRequested: boolean;
  nextSeq: number;
};

export type CicdStepStateRow = {
  stepRunId: string;
  runId: string;
  stepIndex: number;
  type: string;
  name: string;
  status: CicdStepStatus;
  exitCode: number | null;
  tmuxSessionName: string | null;
  logPath: string | null;
  logOffset: number;
  startedAt: number | null;
  finishedAt: number | null;
  stepJson: string;
};

export type InsertRunStateInput = {
  runId: string;
  workflowName: string;
  repoPath: string;
  baseBranch: string;
};

export type InsertStepStateInput = {
  stepRunId: string;
  runId: string;
  stepIndex: number;
  type: "script" | "ssh";
  name: string;
  stepJson: string;
};

// ---- Inserts (at startRun) ------------------------------------------

/**
 * Idempotent insert. A second `startRun` with the same `runId` is a
 * no-op so the WS reconnect-mid-RPC scenario can retry safely (plan
 * §12 risk 2). Returns `true` only when this call inserted the row.
 */
export function insertRunState(input: InsertRunStateInput): boolean {
  const db = getHostDb();
  const result = db
    .prepare(
      `INSERT INTO cicd_run_state
         (run_id, workflow_name, repo_path, base_branch, status)
       VALUES (?, ?, ?, ?, 'pending')
       ON CONFLICT(run_id) DO NOTHING`,
    )
    .run(input.runId, input.workflowName, input.repoPath, input.baseBranch);
  return result.changes > 0;
}

export function insertStepState(input: InsertStepStateInput): void {
  const db = getHostDb();
  db.prepare(
    `INSERT INTO cicd_step_state
       (step_run_id, run_id, step_index, type, name, status, step_json)
     VALUES (?, ?, ?, ?, ?, 'pending', ?)
     ON CONFLICT(step_run_id) DO NOTHING`,
  ).run(
    input.stepRunId,
    input.runId,
    input.stepIndex,
    input.type,
    input.name,
    input.stepJson,
  );
}

// ---- Atomic state+outbox transitions --------------------------------

/**
 * Mark the run as running and stamp the worktree path. Emits a
 * `run_started` outbox event. Single SQLite transaction → either both
 * land or neither.
 */
export function emitRunStarted(input: {
  runId: string;
  worktreePath: string;
  startedAt: number;
}): CicdEventEnvelope {
  return appendEvent(input.runId, {
    kind: "run_started",
    worktreePath: input.worktreePath,
    startedAt: input.startedAt,
  }, (db) => {
    db.prepare(
      `UPDATE cicd_run_state
          SET status = 'running',
              worktree_path = ?,
              started_at = ?
        WHERE run_id = ?`,
    ).run(input.worktreePath, input.startedAt, input.runId);
  });
}

export function emitStepStarted(input: {
  runId: string;
  stepRunId: string;
  tmuxSessionName: string;
  logPath: string;
  startedAt: number;
}): CicdEventEnvelope {
  return appendEvent(input.runId, {
    kind: "step_started",
    stepRunId: input.stepRunId,
    tmuxSessionName: input.tmuxSessionName,
    logPath: input.logPath,
    startedAt: input.startedAt,
  }, (db) => {
    db.prepare(
      `UPDATE cicd_step_state
          SET status = 'running',
              tmux_session_name = ?,
              log_path = ?,
              started_at = ?
        WHERE step_run_id = ?`,
    ).run(
      input.tmuxSessionName,
      input.logPath,
      input.startedAt,
      input.stepRunId,
    );
  });
}

export function emitStepFinished(input: {
  runId: string;
  stepRunId: string;
  status: CicdStepStatus;
  exitCode: number | null;
  logOffset: number;
  finishedAt: number;
}): CicdEventEnvelope {
  return appendEvent(input.runId, {
    kind: "step_finished",
    stepRunId: input.stepRunId,
    status: input.status,
    exitCode: input.exitCode,
    logOffset: input.logOffset,
    finishedAt: input.finishedAt,
  }, (db) => {
    db.prepare(
      `UPDATE cicd_step_state
          SET status = ?,
              exit_code = ?,
              log_offset = ?,
              finished_at = ?
        WHERE step_run_id = ?`,
    ).run(
      input.status,
      input.exitCode,
      input.logOffset,
      input.finishedAt,
      input.stepRunId,
    );
  });
}

export function emitRunFinished(input: {
  runId: string;
  status: CicdRunStatus;
  exitCode: number | null;
  filesChanged: number;
  commitSha: string | null;
  finishedAt: number;
}): CicdEventEnvelope {
  return appendEvent(input.runId, {
    kind: "run_finished",
    status: input.status,
    exitCode: input.exitCode,
    filesChanged: input.filesChanged,
    commitSha: input.commitSha,
    finishedAt: input.finishedAt,
  }, (db) => {
    db.prepare(
      `UPDATE cicd_run_state
          SET status = ?,
              exit_code = ?,
              files_changed = ?,
              commit_sha = ?,
              finished_at = ?
        WHERE run_id = ?`,
    ).run(
      input.status,
      input.exitCode,
      input.filesChanged,
      input.commitSha,
      input.finishedAt,
      input.runId,
    );
  });
}

// ---- Cancel flag (single UPDATE, no outbox row) ---------------------

/**
 * Set `cancel_requested=1` on the run row. No outbox event — cancel is
 * an *intent*, not a state transition. The controller observes the
 * flag between steps and emits the actual `run_finished{cancelled}`
 * event once it can stop cleanly.
 */
export function requestCancel(runId: string): void {
  const db = getHostDb();
  db.prepare(
    `UPDATE cicd_run_state SET cancel_requested = 1 WHERE run_id = ?`,
  ).run(runId);
}

export function isCancelRequested(runId: string): boolean {
  const db = getHostDb();
  const row = db
    .prepare<[string], { cancel_requested: number }>(
      `SELECT cancel_requested FROM cicd_run_state WHERE run_id = ?`,
    )
    .get(runId);
  return (row?.cancel_requested ?? 0) === 1;
}

// ---- Reads ----------------------------------------------------------

export function getRunState(runId: string): CicdRunStateRow | undefined {
  const db = getHostDb();
  const row = db
    .prepare<[string], CicdRunStateDbRow>(
      `SELECT * FROM cicd_run_state WHERE run_id = ?`,
    )
    .get(runId);
  return row ? mapRunRow(row) : undefined;
}

export function getStepStates(runId: string): CicdStepStateRow[] {
  const db = getHostDb();
  const rows = db
    .prepare<[string], CicdStepStateDbRow>(
      `SELECT * FROM cicd_step_state WHERE run_id = ? ORDER BY step_index ASC`,
    )
    .all(runId);
  return rows.map(mapStepRow);
}

/**
 * All runs that are not in a terminal state, with their steps inlined.
 * Used by the host boot-time reconciler to reattach or finalise.
 */
export function loadActiveRuns(): Array<
  CicdRunStateRow & { steps: CicdStepStateRow[] }
> {
  const db = getHostDb();
  const runRows = db
    .prepare<unknown[], CicdRunStateDbRow>(
      `SELECT * FROM cicd_run_state
        WHERE status IN ('pending', 'running')
        ORDER BY started_at ASC`,
    )
    .all();
  return runRows.map((row) => {
    const run = mapRunRow(row);
    return { ...run, steps: getStepStates(run.runId) };
  });
}

/**
 * Set of currently-tracked runIds — used by the reconciler when it
 * sweeps `/tmp/vibe-ci-keys/<runId>/` for orphan credential
 * tempfiles.
 */
export function listAllRunIds(): string[] {
  const db = getHostDb();
  const rows = db
    .prepare<unknown[], { run_id: string }>(
      `SELECT run_id FROM cicd_run_state`,
    )
    .all();
  return rows.map((r) => r.run_id);
}

// ---- Cleanup --------------------------------------------------------

/**
 * Remove the run + its steps + any undelivered outbox rows. Called when
 * the web user clicks "delete run" via the `cicd.removeWorktree` RPC.
 * Step rows cascade via FK; outbox rows have no FK so we drop them
 * explicitly.
 */
export function deleteRunState(runId: string): void {
  const db = getHostDb();
  const tx = db.transaction(() => {
    db.prepare(`DELETE FROM cicd_event_outbox WHERE run_id = ?`).run(runId);
    db.prepare(`DELETE FROM cicd_run_state WHERE run_id = ?`).run(runId);
    // cicd_step_state cascades via FK
  });
  tx();
}

// ---- Outbox helpers (used by the relay in H3) -----------------------

export type CicdOutboxEntry = {
  eventId: string;
  runId: string;
  seq: number;
  payload: CicdEventPayload;
  createdAt: number;
  attempts: number;
  lastError: string | null;
};

export function listDueCicdOutbox(
  limit: number,
  now: number = Date.now(),
): CicdOutboxEntry[] {
  const db = getHostDb();
  const rows = db
    .prepare<
      [number, number],
      {
        event_id: string;
        run_id: string;
        seq: number;
        payload: string;
        created_at: number;
        attempts: number;
        last_error: string | null;
      }
    >(
      `SELECT event_id, run_id, seq, payload, created_at, attempts, last_error
         FROM cicd_event_outbox
        WHERE next_attempt <= ?
        ORDER BY next_attempt ASC, seq ASC
        LIMIT ?`,
    )
    .all(now, limit);
  return rows.map((row) => ({
    eventId: row.event_id,
    runId: row.run_id,
    seq: row.seq,
    payload: JSON.parse(row.payload) as CicdEventPayload,
    createdAt: row.created_at,
    attempts: row.attempts,
    lastError: row.last_error,
  }));
}

export function deleteCicdOutbox(eventIds: string[]): void {
  if (eventIds.length === 0) return;
  const db = getHostDb();
  const placeholders = eventIds.map(() => "?").join(", ");
  db.prepare(
    `DELETE FROM cicd_event_outbox WHERE event_id IN (${placeholders})`,
  ).run(...eventIds);
}

export function deferCicdOutbox(
  eventIds: string[],
  error: string,
  now: number = Date.now(),
): void {
  if (eventIds.length === 0) return;
  const db = getHostDb();
  const placeholders = eventIds.map(() => "?").join(", ");
  // Same exponential backoff as the agent-events outbox: cap 60s.
  db.prepare(
    `UPDATE cicd_event_outbox
        SET attempts = attempts + 1,
            next_attempt = ? + MIN(60000, 500 * (1 << MIN(attempts + 1, 10))),
            last_error = ?
      WHERE event_id IN (${placeholders})`,
  ).run(now, error.slice(0, 1000), ...eventIds);
}

export function countCicdOutbox(): number {
  const db = getHostDb();
  const row = db
    .prepare<unknown[], { n: number }>(
      `SELECT COUNT(*) AS n FROM cicd_event_outbox`,
    )
    .get();
  return row?.n ?? 0;
}

// ---- Internals ------------------------------------------------------

type CicdRunStateDbRow = {
  run_id: string;
  workflow_name: string;
  worktree_path: string | null;
  repo_path: string;
  base_branch: string;
  status: string;
  exit_code: number | null;
  files_changed: number | null;
  commit_sha: string | null;
  started_at: number | null;
  finished_at: number | null;
  cancel_requested: number;
  next_seq: number;
};

type CicdStepStateDbRow = {
  step_run_id: string;
  run_id: string;
  step_index: number;
  type: string;
  name: string;
  status: string;
  exit_code: number | null;
  tmux_session_name: string | null;
  log_path: string | null;
  log_offset: number;
  started_at: number | null;
  finished_at: number | null;
  step_json: string;
};

function mapRunRow(row: CicdRunStateDbRow): CicdRunStateRow {
  return {
    runId: row.run_id,
    workflowName: row.workflow_name,
    worktreePath: row.worktree_path,
    repoPath: row.repo_path,
    baseBranch: row.base_branch,
    status: row.status as CicdRunStatus,
    exitCode: row.exit_code,
    filesChanged: row.files_changed,
    commitSha: row.commit_sha,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    cancelRequested: row.cancel_requested === 1,
    nextSeq: row.next_seq,
  };
}

function mapStepRow(row: CicdStepStateDbRow): CicdStepStateRow {
  return {
    stepRunId: row.step_run_id,
    runId: row.run_id,
    stepIndex: row.step_index,
    type: row.type,
    name: row.name,
    status: row.status as CicdStepStatus,
    exitCode: row.exit_code,
    tmuxSessionName: row.tmux_session_name,
    logPath: row.log_path,
    logOffset: row.log_offset,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    stepJson: row.step_json,
  };
}

/**
 * Wrap a state-row update + outbox-insert + seq-bump in a single
 * SQLite transaction. The caller's `mutateState` callback runs first
 * inside the tx and is responsible for the UPDATE on cicd_run_state /
 * cicd_step_state. The envelope returned is what in-process subscribers
 * (the run-controller's listeners) consume.
 */
function appendEvent(
  runId: string,
  payload: CicdEventPayload,
  mutateState: (db: ReturnType<typeof getHostDb>) => void,
): CicdEventEnvelope {
  const db = getHostDb();
  const eventId = randomUUID();
  const createdAt = Date.now();
  const payloadJson = JSON.stringify(payload);

  const tx = db.transaction((): CicdEventEnvelope => {
    const seqRow = db
      .prepare<[string], { next_seq: number }>(
        `SELECT next_seq FROM cicd_run_state WHERE run_id = ?`,
      )
      .get(runId);
    if (!seqRow) {
      throw new Error(`cicd run ${runId} not registered`);
    }
    const seq = seqRow.next_seq;

    mutateState(db);

    db.prepare(
      `UPDATE cicd_run_state SET next_seq = next_seq + 1 WHERE run_id = ?`,
    ).run(runId);

    db.prepare(
      `INSERT INTO cicd_event_outbox
         (event_id, run_id, seq, payload, created_at, next_attempt)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(eventId, runId, seq, payloadJson, createdAt, createdAt);

    return { eventId, runId, seq, createdAt, payload };
  });

  return tx();
}
