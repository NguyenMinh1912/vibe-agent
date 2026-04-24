import type { NextRequest, NextResponse } from "next/server";

import { fail } from "./response";

export type RouteContext<TParams = Record<string, string>> = {
  params: Promise<TParams>;
};

export type RouteHandler<TParams = Record<string, string>> = (
  req: NextRequest,
  ctx: RouteContext<TParams>,
) => Promise<NextResponse> | NextResponse;

/**
 * Wraps a Next.js route handler so thrown errors (including ApiError) are
 * converted to a consistent JSON envelope. Use for every route handler.
 */
export function handler<TParams = Record<string, string>>(
  fn: RouteHandler<TParams>,
): RouteHandler<TParams> {
  return async (req, ctx) => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      return fail(err);
    }
  };
}
