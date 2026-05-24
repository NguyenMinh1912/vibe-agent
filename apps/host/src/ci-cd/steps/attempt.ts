/**
 * Helpers for the retry wrapper's plumbing through step strategies.
 * Centralised so adding a new step kind doesn't have to re-derive the
 * processName / truncateLog formula every time.
 */
export function attemptProcessName(
  baseName: (attempt?: number) => string,
  attempt: number | undefined,
): string {
  return baseName(attempt);
}

/** Truncate the logfile on attempt 1, append on attempt ≥ 2. */
export function shouldTruncateLog(attempt: number | undefined): boolean {
  return (attempt ?? 1) === 1;
}
