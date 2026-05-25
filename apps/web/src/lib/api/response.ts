import { NextResponse } from "next/server";

import { isPostgresError, mapDbError } from "@/server/db/errors";
import { createLogger } from "@/server/log";
import type { ApiMeta, ApiResponse } from "@/types/api.types";

import { ApiError, ErrorCode, isApiError } from "./errors";

const log = createLogger("api");

export function ok<T>(
  data: T,
  init?: { status?: number; meta?: ApiMeta; headers?: HeadersInit },
): NextResponse<ApiResponse<T>> {
  return NextResponse.json<ApiResponse<T>>(
    { ok: true, data, ...(init?.meta ? { meta: init.meta } : {}) },
    { status: init?.status ?? 200, headers: init?.headers },
  );
}

export function created<T>(
  data: T,
  init?: { headers?: HeadersInit },
): NextResponse<ApiResponse<T>> {
  return ok(data, { status: 201, headers: init?.headers });
}

export function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 });
}

export function fail(
  error: ApiError | Error | unknown,
): NextResponse<ApiResponse<never>> {
  // Postgres errors that bubble up from Drizzle should never reach the
  // client as raw driver strings. Translate first so a unique-violation
  // becomes 409, a missing FK becomes 422, etc.
  if (!isApiError(error) && isPostgresError(error)) {
    error = mapDbError(error);
  }

  if (isApiError(error)) {
    // Server-side `ApiError`s carry a cause when they wrap a lower-level
    // failure (DB constraint, subprocess, etc.). The client only sees
    // `code` / `message` / `details`, but operators need the underlying
    // chain in logs to actually debug a 5xx.
    if (error.status >= 500) {
      log.error("api error", error, { code: error.code });
    } else if (error.status !== 401) {
      // Surface 4xx (other than the noisy UNAUTHORIZED check that fires
      // on every unauthenticated request) at warn so failures like
      // NOT_FOUND / FORBIDDEN / UNPROCESSABLE show up in the console.
      // Otherwise these are invisible from the server side and the
      // client only sees a status code with no diagnostic context.
      log.warn("api error", {
        code: error.code,
        status: error.status,
        message: error.message,
      });
    }
    return NextResponse.json<ApiResponse<never>>(
      {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      },
      { status: error.status },
    );
  }

  // Unknown thrown value reached the route boundary — always log (this
  // is what surfaces "Failed to insert X" style throws and stray
  // promise rejections that aren't ApiError). Never leak the message
  // to the client; ship a generic 500.
  log.error("unhandled error", error);
  return NextResponse.json<ApiResponse<never>>(
    {
      ok: false,
      error: { code: ErrorCode.INTERNAL, message: "Internal server error" },
    },
    { status: 500 },
  );
}
