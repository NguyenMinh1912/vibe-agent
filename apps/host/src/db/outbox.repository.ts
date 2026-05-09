import { getHostDb } from "./client";

/**
 * SQLite operations on `event_outbox` — the queue of agent events the
 * relay needs to deliver to the web app's ingest endpoint. Each row
 * references an entry in `agent_events` (so `payload` etc. are joined
 * back at read time rather than denormalised).
 */

export type OutboxEntry = {
  eventId: string;
  sessionId: string;
  seq: number;
  payload: unknown;
  ndjsonOffset: number;
  createdAt: number;
  attempts: number;
  lastError: string | null;
};

/**
 * Pull up to `limit` outbox rows whose next_attempt has elapsed, joined
 * with their event payload. Ordered by next_attempt so retries don't
 * get permanently overtaken by fresh events. Doesn't take any locks —
 * the relay is the only caller and it processes serially.
 */
export function listDueOutboxEntries(
  limit: number,
  now: number = Date.now(),
): OutboxEntry[] {
  const db = getHostDb();
  const rows = db
    .prepare<
      [number, number],
      {
        event_id: string;
        session_id: string;
        seq: number;
        payload: string;
        ndjson_offset: number;
        created_at: number;
        attempts: number;
        last_error: string | null;
      }
    >(
      `SELECT
         o.event_id      AS event_id,
         o.session_id    AS session_id,
         o.attempts      AS attempts,
         o.last_error    AS last_error,
         e.seq           AS seq,
         e.payload       AS payload,
         e.ndjson_offset AS ndjson_offset,
         e.created_at    AS created_at
       FROM event_outbox o
       INNER JOIN agent_events e ON e.event_id = o.event_id
       WHERE o.next_attempt <= ?
       ORDER BY o.next_attempt ASC, e.seq ASC
       LIMIT ?`,
    )
    .all(now, limit);
  return rows.map((row) => ({
    eventId: row.event_id,
    sessionId: row.session_id,
    seq: row.seq,
    payload: JSON.parse(row.payload),
    ndjsonOffset: row.ndjson_offset,
    createdAt: row.created_at,
    attempts: row.attempts,
    lastError: row.last_error,
  }));
}

/**
 * Drop accepted rows from the outbox. Called after the receiver ACKs
 * the batch. Uses a single delete with `IN` so it's one round-trip.
 */
export function deleteOutboxEntries(eventIds: string[]): void {
  if (eventIds.length === 0) return;
  const db = getHostDb();
  const placeholders = eventIds.map(() => "?").join(", ");
  db.prepare(
    `DELETE FROM event_outbox WHERE event_id IN (${placeholders})`,
  ).run(...eventIds);
}

/**
 * Bump attempts + push next_attempt out for rows that failed delivery.
 * Backoff is exponential capped at 1 minute so a long web outage doesn't
 * grow into hour-long retries that delay catch-up when web returns.
 */
export function deferOutboxEntries(
  eventIds: string[],
  error: string,
  now: number = Date.now(),
): void {
  if (eventIds.length === 0) return;
  const db = getHostDb();
  const placeholders = eventIds.map(() => "?").join(", ");
  // Backoff = min(60_000, 500 * 2^attempts). attempts is incremented in
  // the same UPDATE so the new value is what the next-attempt math sees.
  db.prepare(
    `UPDATE event_outbox
        SET attempts = attempts + 1,
            next_attempt = ? + MIN(60000, 500 * (1 << MIN(attempts + 1, 10))),
            last_error = ?
      WHERE event_id IN (${placeholders})`,
  ).run(now, error.slice(0, 1000), ...eventIds);
}

export function countOutbox(): number {
  const db = getHostDb();
  const row = db
    .prepare<unknown[], { n: number }>(
      "SELECT COUNT(*) AS n FROM event_outbox",
    )
    .get();
  return row?.n ?? 0;
}
