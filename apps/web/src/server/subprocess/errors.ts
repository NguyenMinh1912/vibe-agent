import "server-only";

import { ApiError } from "@/lib/api/errors";

/**
 * Helpers for turning child-process failures into user-visible
 * `ApiError`s without losing the underlying cause.
 *
 * Most exec/spawn failures fall into a handful of buckets:
 *  - The binary isn't installed (Node sets `err.code === "ENOENT"`).
 *  - The binary is installed but isn't authenticated against an
 *    external service (gh, gcloud, etc.).
 *  - The binary ran and exited non-zero — the real reason lives on
 *    `err.stderr`.
 *
 * Each repository previously rolled its own classifier; this module
 * is the single source of truth so the messages stay consistent and
 * the original error always survives as `cause` for ops logging.
 */

export function extractStderr(err: unknown): string {
  if (err && typeof err === "object" && "stderr" in err) {
    const s = (err as { stderr?: unknown }).stderr;
    if (typeof s === "string") return s;
    if (s instanceof Buffer) return s.toString("utf8");
  }
  return err instanceof Error ? err.message : String(err);
}

export function isMissingBinary(err: unknown, binary: string): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "ENOENT") return true;
  // Some wrappers (`exec`, `execFile`) report the missing binary in
  // stderr rather than via err.code; keep a fallback string check so
  // we still catch those.
  const stderr = extractStderr(err);
  return stderr.includes("ENOENT") && stderr.includes(binary);
}

export type SubprocessErrorOpts = {
  /** Name of the binary that failed, e.g. "git" or "gh". */
  binary: string;
  /**
   * Human-readable verb + object, used as the message prefix on the
   * generic stderr branch. Example: "git push", "gh pr create".
   */
  operation: string;
  /** Extra sentence appended to the missing-binary message. */
  installHint?: string;
  /**
   * When set and the stderr matches a "not logged in / not
   * authenticated" pattern, this message is used verbatim.
   */
  authHint?: string;
};

/**
 * Classifies a child-process error into the closest `ApiError`:
 *  - missing binary → UNPROCESSABLE with an install hint.
 *  - "not authenticated" pattern in stderr → UNPROCESSABLE with the
 *    caller-supplied authHint.
 *  - otherwise → UNPROCESSABLE with `operation` + sanitised stderr.
 *
 * The original error is preserved as `cause` in every case.
 */
export function subprocessError(
  err: unknown,
  opts: SubprocessErrorOpts,
): ApiError {
  if (isMissingBinary(err, opts.binary)) {
    const hint = opts.installHint ? ` ${opts.installHint}` : "";
    return ApiError.unprocessable(
      `${opts.binary} is not installed on the server.${hint}`,
      undefined,
      { cause: err },
    );
  }
  const stderr = extractStderr(err);
  if (opts.authHint && /not (logged in|authenticated)/i.test(stderr)) {
    return ApiError.unprocessable(opts.authHint, undefined, { cause: err });
  }
  const detail =
    stderr.trim() || (err instanceof Error ? err.message : String(err));
  return ApiError.unprocessable(`${opts.operation} failed: ${detail}`, undefined, {
    cause: err,
  });
}
