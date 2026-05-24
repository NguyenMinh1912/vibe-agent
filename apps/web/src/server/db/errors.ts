import "server-only";

import { ApiError } from "@/lib/api/errors";

/**
 * Maps a low-level Postgres error to the right `ApiError` so the client
 * gets a stable code instead of a generic 500 with a leaked driver
 * message.
 *
 * Only well-known SQLSTATE codes are translated; anything else falls
 * through to `ApiError.internal()` with the original error preserved
 * as `cause` for server-side logging via [[response-fail-logger]].
 *
 * Codes covered (Postgres ERRCODES):
 *   23505 unique_violation        → CONFLICT (409)
 *   23503 foreign_key_violation   → UNPROCESSABLE (422)
 *   23502 not_null_violation      → UNPROCESSABLE (422)
 *   23514 check_violation         → UNPROCESSABLE (422)
 *   22P02 invalid_text_repr.      → BAD_REQUEST (400)  — e.g. malformed uuid
 *   40P01 deadlock_detected       → INTERNAL (500, transient)
 *   40001 serialization_failure   → INTERNAL (500, transient)
 *   57014 query_canceled          → INTERNAL (500, statement timeout)
 *
 * For unique-violations the constraint name is included in the message
 * so logs make the offending key obvious (the client still only sees
 * the human-readable text plus the constraint name; no row data leaks).
 */

type PgErrorShape = {
  code: string;
  message?: string;
  detail?: string;
  constraint_name?: string;
  table_name?: string;
  column_name?: string;
};

export function isPostgresError(err: unknown): err is PgErrorShape & Error {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: unknown }).code;
  // PostgresError codes are 5-character SQLSTATE strings.
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code);
}

export function mapDbError(err: unknown): ApiError {
  if (!isPostgresError(err)) {
    return ApiError.internal("Internal server error", { cause: err });
  }

  const constraint = err.constraint_name ? ` (${err.constraint_name})` : "";

  switch (err.code) {
    case "23505": // unique_violation
      return ApiError.conflict(`Resource already exists${constraint}`, {
        cause: err,
      });
    case "23503": // foreign_key_violation
      return ApiError.unprocessable(
        `Referenced resource does not exist${constraint}`,
        undefined,
        { cause: err },
      );
    case "23502": // not_null_violation
      return ApiError.unprocessable(
        err.column_name
          ? `Missing required field: ${err.column_name}`
          : "Missing required field",
        undefined,
        { cause: err },
      );
    case "23514": // check_violation
      return ApiError.unprocessable(`Constraint violated${constraint}`, undefined, {
        cause: err,
      });
    case "22P02": // invalid_text_representation
      return ApiError.badRequest("Invalid value", undefined, { cause: err });
    case "40P01": // deadlock_detected
    case "40001": // serialization_failure
    case "57014": // query_canceled (statement timeout)
      return ApiError.internal("Database busy, please retry", { cause: err });
    default:
      return ApiError.internal("Internal server error", { cause: err });
  }
}
