export const ErrorCode = {
  BAD_REQUEST: "BAD_REQUEST",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  UNPROCESSABLE: "UNPROCESSABLE",
  RATE_LIMITED: "RATE_LIMITED",
  INTERNAL: "INTERNAL",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.details = details;
  }

  static badRequest(message = "Bad request", details?: unknown) {
    return new ApiError(ErrorCode.BAD_REQUEST, message, details);
  }
  static unauthorized(message = "Unauthorized") {
    return new ApiError(ErrorCode.UNAUTHORIZED, message);
  }
  static forbidden(message = "Forbidden") {
    return new ApiError(ErrorCode.FORBIDDEN, message);
  }
  static notFound(message = "Not found") {
    return new ApiError(ErrorCode.NOT_FOUND, message);
  }
  static conflict(message = "Conflict") {
    return new ApiError(ErrorCode.CONFLICT, message);
  }
  static unprocessable(message = "Validation failed", details?: unknown) {
    return new ApiError(ErrorCode.UNPROCESSABLE, message, details);
  }
  static rateLimited(message = "Too many requests") {
    return new ApiError(ErrorCode.RATE_LIMITED, message);
  }
  static internal(message = "Internal server error") {
    return new ApiError(ErrorCode.INTERNAL, message);
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}
