import "server-only";

import type { NextRequest } from "next/server";

import { getSession, type Session } from "@/server/auth/session";

import { ApiError } from "./errors";

/**
 * Resolve the current session or throw UNAUTHORIZED.
 * Use inside a `handler()`-wrapped route so the error is serialized.
 */
export async function requireSession(req: NextRequest): Promise<Session> {
  const session = await getSession(req);
  if (!session) throw ApiError.unauthorized();
  return session;
}

/**
 * Require the session to have one of the given roles (or throw FORBIDDEN).
 */
export async function requireRole(
  req: NextRequest,
  roles: readonly Session["user"]["role"][],
): Promise<Session> {
  const session = await requireSession(req);
  if (!roles.includes(session.user.role)) {
    throw ApiError.forbidden();
  }
  return session;
}
