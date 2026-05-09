import { randomUUID } from "node:crypto";

import { getHostDb } from "./client";

/**
 * SQLite operations on the host's `agent_events` + `event_outbox` +
 * `run_state.ndjson_offset` triple. The append happens in a single
 * transaction so the offset never points past an event we don't have
 * stored, and so the outbox always has a row for every event the host
 * accepted.
 *
 * Phase C: host is the source of truth for what claude emitted; web's
 * Postgres is fed by the WS stream as today (dual-write). Phase D adds
 * the outbox relay that drains `event_outbox` to web.
 */

export type AgentEventRow = {
  eventId: string;
  sessionId: string;
  seq: number;
  payload: unknown;
  ndjsonOffset: number;
  createdAt: number;
};

export type AppendInput = {
  sessionId: string;
  payload: unknown;
  ndjsonOffset: number;
};

export type AppendResult = {
  eventId: string;
  seq: number;
  createdAt: number;
};

/**
 * Append a parsed NDJSON event to the host's store atomically:
 *  1. Compute next seq (max+1) for the session.
 *  2. Insert into agent_events.
 *  3. Insert a delivery row into event_outbox (next_attempt = now,
 *     attempts = 0) so the relay (Phase D) picks it up.
 *  4. Bump run_state.ndjson_offset so a re-attach after a host restart
 *     doesn't re-tail past lines already persisted here.
 */
export function appendAgentEvent(input: AppendInput): AppendResult {
  const db = getHostDb();
  const eventId = randomUUID();
  const createdAt = Date.now();
  const payloadJson = JSON.stringify(input.payload);

  const tx = db.transaction((): AppendResult => {
    const seqRow = db
      .prepare<[string], { value: number | null }>(
        "SELECT MAX(seq) AS value FROM agent_events WHERE session_id = ?",
      )
      .get(input.sessionId);
    const seq = (seqRow?.value ?? -1) + 1;

    db.prepare(
      `INSERT INTO agent_events
         (event_id, session_id, seq, payload, ndjson_offset, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(eventId, input.sessionId, seq, payloadJson, input.ndjsonOffset, createdAt);

    db.prepare(
      `INSERT INTO event_outbox (event_id, session_id, attempts, next_attempt)
       VALUES (?, ?, 0, ?)`,
    ).run(eventId, input.sessionId, createdAt);

    db.prepare(
      `UPDATE run_state SET ndjson_offset = ? WHERE session_id = ?`,
    ).run(input.ndjsonOffset, input.sessionId);

    return { eventId, seq, createdAt };
  });

  return tx();
}

/**
 * Read a contiguous block of events for replay. Used by the
 * agent-events stream handler when a subscriber arrives with a
 * fromOffset that's behind the current head — we feed them the gap from
 * SQLite before attaching them to the live bus.
 *
 * Returns events with `ndjson_offset >= fromOffset` ordered by seq
 * ascending.
 */
export function listEventsFromOffset(
  sessionId: string,
  fromOffset: number,
): AgentEventRow[] {
  const db = getHostDb();
  const rows = db
    .prepare<
      [string, number],
      {
        event_id: string;
        session_id: string;
        seq: number;
        payload: string;
        ndjson_offset: number;
        created_at: number;
      }
    >(
      `SELECT event_id, session_id, seq, payload, ndjson_offset, created_at
         FROM agent_events
        WHERE session_id = ? AND ndjson_offset >= ?
        ORDER BY seq ASC`,
    )
    .all(sessionId, fromOffset);
  return rows.map((row) => ({
    eventId: row.event_id,
    sessionId: row.session_id,
    seq: row.seq,
    payload: JSON.parse(row.payload),
    ndjsonOffset: row.ndjson_offset,
    createdAt: row.created_at,
  }));
}
