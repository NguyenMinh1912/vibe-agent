import type { CicdEventPayload } from "@vibe/host-protocol";

import { getHostDb } from "../db/client";

/**
 * Outbox-delivery helpers for the `cicd_event_outbox` table. Used by
 * `apps/host/src/outbox/relay.ts` once events have been written by
 * `./lifecycle-events.repo`'s `appendEvent` transaction.
 */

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
