import "server-only";

import type { NextRequest } from "next/server";

import { resolveApiKeySession } from "@/server/auth/api-key.service";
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

export type AuthSource = "session" | "api_key";

// Session-scoped context attached to MCP requests that carry the
// X-Vibe-Session-Id header. Populated by the MCP route after verifying
// the named session belongs to the agent backing the bearer token, so
// tools like `get_current_session_context` can report which issue and
// project the calling agent is running against.
export type ActorSessionContext = {
  sessionId: string;
  issueId: string;
  projectId: string;
  issueKey: string;
  projectKey: string;
  // The agent backing the calling session. Used to scope per-agent
  // resources (e.g. agent context docs) so each agent only sees its own.
  agentId: string;
};
export type Actor = Session & {
  source: AuthSource;
  sessionContext?: ActorSessionContext;
};

function readBearerToken(req: NextRequest): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const [scheme, ...rest] = header.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer") return null;
  const token = rest.join(" ").trim();
  return token.length > 0 ? token : null;
}

/**
 * Resolve the calling actor from either an API key (`Authorization: Bearer
 * <token>`) or a session cookie. API key takes precedence so MCP clients
 * that happen to also have a stale browser cookie still authenticate as
 * the key owner. Throws UNAUTHORIZED if neither is valid.
 */
export async function requireActor(req: NextRequest): Promise<Actor> {
  const token = readBearerToken(req);
  if (token) {
    const apiKeySession = await resolveApiKeySession(token);
    if (apiKeySession) return { ...apiKeySession, source: "api_key" };
    throw ApiError.unauthorized("Invalid or revoked API key");
  }
  const session = await getSession(req);
  if (!session) throw ApiError.unauthorized();
  return { ...session, source: "session" };
}
