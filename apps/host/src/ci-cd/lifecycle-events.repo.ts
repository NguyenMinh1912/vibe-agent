import { randomUUID } from "node:crypto";

import type {
  CicdEventEnvelope,
  CicdEventPayload,
  CicdRunStatus,
  CicdStepStatus,
} from "@vibe/host-protocol";

import { getHostDb } from "../db/client";

/**
 * Lifecycle-event emission for CI/CD runs. Each `emitX` function wraps a
 * `cicd_run_state` / `cicd_step_state` UPDATE *and* a `cicd_event_outbox`
 * INSERT *and* a `next_seq` bump in a single SQLite transaction, so the
 * outbox can't drift from in-DB state.
 *
 * Plain CRUD on the same tables lives in `./run-state.repo`; outbox
 * delivery helpers (listDue / delete / defer) live in `./outbox.repo`.
 */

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
  processName: string;
  logPath: string;
  startedAt: number;
}): CicdEventEnvelope {
  return appendEvent(input.runId, {
    kind: "step_started",
    stepRunId: input.stepRunId,
    processName: input.processName,
    logPath: input.logPath,
    startedAt: input.startedAt,
  }, (db) => {
    db.prepare(
      `UPDATE cicd_step_state
          SET status = 'running',
              process_name = ?,
              log_path = ?,
              started_at = ?
        WHERE step_run_id = ?`,
    ).run(
      input.processName,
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
  /**
   * Structured payload the step produced. Forwarded to the web's
   * `cicd_step_runs.output` column. Omit / pass null when the step
   * kind doesn't produce a payload (script/ssh).
   */
  output?: Record<string, unknown> | null;
}): CicdEventEnvelope {
  return appendEvent(input.runId, {
    kind: "step_finished",
    stepRunId: input.stepRunId,
    status: input.status,
    exitCode: input.exitCode,
    logOffset: input.logOffset,
    finishedAt: input.finishedAt,
    output: input.output ?? undefined,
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
