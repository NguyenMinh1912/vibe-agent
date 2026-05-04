import { ZodError } from "zod";

/**
 * Errors that originate inside host modules and should be surfaced to the
 * HTTP boundary as a specific status code. The web app's HTTP HostClient
 * translates these back into its own `ApiError` so route handlers see the
 * same shape they did when these modules ran in-process.
 */
export type HostErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "unprocessable"
  | "internal";

const STATUS: Record<HostErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unprocessable: 422,
  internal: 500,
};

export class HostError extends Error {
  readonly code: HostErrorCode;
  readonly status: number;

  constructor(code: HostErrorCode, message: string) {
    super(message);
    this.code = code;
    this.status = STATUS[code];
  }

  static badRequest(message: string) {
    return new HostError("bad_request", message);
  }
  static forbidden(message: string) {
    return new HostError("forbidden", message);
  }
  static notFound(message: string) {
    return new HostError("not_found", message);
  }
  static conflict(message: string) {
    return new HostError("conflict", message);
  }
  static unprocessable(message: string) {
    return new HostError("unprocessable", message);
  }
  static internal(message: string) {
    return new HostError("internal", message);
  }
}

export type HostErrorBody = {
  error: { code: HostErrorCode; message: string };
};

export function toErrorBody(err: unknown): {
  body: HostErrorBody;
  status: number;
} {
  if (err instanceof HostError) {
    return {
      body: { error: { code: err.code, message: err.message } },
      status: err.status,
    };
  }
  if (err instanceof ZodError) {
    // Schema-validation failures are caller errors, not host bugs.
    const first = err.issues[0];
    const path = first?.path.join(".") || "(root)";
    const message = `Invalid request: ${path}: ${first?.message ?? "validation failed"}`;
    return {
      body: { error: { code: "bad_request", message } },
      status: 400,
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    body: { error: { code: "internal", message } },
    status: 500,
  };
}
