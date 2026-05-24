import type {
  CicdRunStatus,
  CicdStepInput,
  CicdStepStatus,
} from "@vibe/host-protocol";

import { getHostDb } from "../db/client";

/**
 * CRUD on `cicd_run_state` / `cicd_step_state`. Lifecycle-event emission
 * (which wraps a state UPDATE + outbox INSERT in one transaction) lives
 * in `./lifecycle-events.repo` — this module owns the plain inserts,
 * reads, the cancel flag, and run deletion.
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

export type CicdStepPhase = "main" | "post";

export type CicdStepStateRow = {
  stepRunId: string;
  runId: string;
  stepIndex: number;
  type: string;
  name: string;
  status: CicdStepStatus;
  exitCode: number | null;
  processName: string | null;
  logPath: string | null;
  logOffset: number;
  startedAt: number | null;
  finishedAt: number | null;
  stepJson: string;
  phase: CicdStepPhase;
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
  /** Step kind discriminator. Tracks `CicdStepInput["kind"]` automatically. */
  type: CicdStepInput["kind"];
  name: string;
  stepJson: string;
  /** 'main' (DAG step) or 'post' (always-runs cleanup hook). Default 'main'. */
  phase?: CicdStepPhase;
};

// ---- Inserts (at startRun) ------------------------------------------

/**
 * Idempotent insert. A second `startRun` with the same `runId` is a
 * no-op so the WS reconnect-mid-RPC scenario can retry safely.
 * Returns `true` only when this call inserted the row.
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
       (step_run_id, run_id, step_index, type, name, status, step_json, phase)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
     ON CONFLICT(step_run_id) DO NOTHING`,
  ).run(
    input.stepRunId,
    input.runId,
    input.stepIndex,
    input.type,
    input.name,
    input.stepJson,
    input.phase ?? "main",
  );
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

// ---- Row mappers ----------------------------------------------------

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
  process_name: string | null;
  log_path: string | null;
  log_offset: number;
  started_at: number | null;
  finished_at: number | null;
  step_json: string;
  phase: string;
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
    processName: row.process_name,
    logPath: row.log_path,
    logOffset: row.log_offset,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    stepJson: row.step_json,
    phase: (row.phase === "post" ? "post" : "main") as CicdStepPhase,
  };
}
