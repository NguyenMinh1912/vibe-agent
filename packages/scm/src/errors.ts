/**
 * Framework-neutral error raised by the shared SCM layer. The web and
 * host wrappers translate `kind` into their own `ApiError` / `HostError`
 * so the package never depends on either app's error types.
 */

export type ScmErrorKind =
  | "auth" // missing / invalid credentials, or insufficient scope (401/403)
  | "not_found" // repo or PR doesn't exist / isn't visible (404)
  | "rate_limit" // provider throttled us (429)
  | "unsupported" // e.g. SSH origin for an API-only operation
  | "io" // network / timeout / unparseable response
  | "unprocessable"; // everything else (provider returned an error body)

export class ScmError extends Error {
  readonly kind: ScmErrorKind;
  readonly status?: number;

  constructor(
    kind: ScmErrorKind,
    message: string,
    opts?: { status?: number; cause?: unknown },
  ) {
    super(message, opts?.cause === undefined ? undefined : { cause: opts.cause });
    this.name = "ScmError";
    this.kind = kind;
    this.status = opts?.status;
  }
}

export function isScmError(err: unknown): err is ScmError {
  return err instanceof ScmError;
}
