import { getHostDb } from "./client";

/**
 * Shared backoff helper for the host's two outbox tables
 * (`event_outbox` for agent events, `cicd_event_outbox` for CI/CD).
 * Each table had a hand-rolled `UPDATE … SET attempts = attempts + 1,
 * next_attempt = ? + MIN(60000, 500 * (1 << MIN(attempts + 1, 10)))`
 * with the same constants — collapsing the two into one helper means
 * future backoff tweaks land in one place.
 */

/**
 * Cap on the per-row retry delay. 60s is short enough that a long web
 * outage doesn't grow into hour-long retries that delay catch-up when
 * web returns.
 */
export const OUTBOX_BACKOFF_MAX_MS = 60_000;

/**
 * Initial retry interval. The shift formula doubles this on every
 * attempt up to {@link OUTBOX_BACKOFF_MAX_MS}.
 */
export const OUTBOX_BACKOFF_INITIAL_MS = 500;

/**
 * Hard cap on the `last_error` text written into the outbox row. Long
 * error chains lose detail but keep the SQLite row size predictable.
 */
export const OUTBOX_ERROR_MAX_CHARS = 1_000;

/**
 * Cap on the bitshift exponent so we never overflow on attempt 31+.
 * With initial=500ms and max=60s the formula plateaus at attempt ≈ 7,
 * but `MIN(attempts + 1, 10)` keeps the arithmetic safe regardless.
 */
const SHIFT_CAP = 10;

/**
 * SQL fragment computing the next-attempt delay. `?` is a placeholder
 * for `now`; callers prepend it in the parameter list. Embedded into a
 * larger UPDATE statement by {@link deferOutboxRows}.
 */
const NEXT_ATTEMPT_SQL = `? + MIN(${OUTBOX_BACKOFF_MAX_MS}, ${OUTBOX_BACKOFF_INITIAL_MS} * (1 << MIN(attempts + 1, ${SHIFT_CAP})))`;

/**
 * Bump attempts + push next_attempt out for rows that failed delivery.
 * Backoff is exponential, capped at {@link OUTBOX_BACKOFF_MAX_MS}.
 *
 * `tableName` is interpolated, not parameterised — SQLite forbids
 * binding identifiers. Only this module's callers (the two outbox
 * repositories) pass it, and they pass a literal string constant; do
 * not forward user input here.
 */
export function deferOutboxRows(
  tableName: "event_outbox" | "cicd_event_outbox",
  eventIds: string[],
  error: string,
  now: number = Date.now(),
): void {
  if (eventIds.length === 0) return;
  const db = getHostDb();
  const placeholders = eventIds.map(() => "?").join(", ");
  db.prepare(
    `UPDATE ${tableName}
        SET attempts = attempts + 1,
            next_attempt = ${NEXT_ATTEMPT_SQL},
            last_error = ?
      WHERE event_id IN (${placeholders})`,
  ).run(now, error.slice(0, OUTBOX_ERROR_MAX_CHARS), ...eventIds);
}
