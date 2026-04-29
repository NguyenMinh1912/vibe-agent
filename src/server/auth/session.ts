import "server-only";

import type { NextRequest } from "next/server";

import { readSessionCookie } from "./cookies";
import { verifySessionToken } from "./jwt";

export type UserRole = "admin" | "member";

export type SessionAgent = {
  id: string;
  // Tools this agent's API key may invoke through the MCP endpoint.
  // `null` means "user-bound key, no per-agent restriction" (set by
  // resolveApiKeySession only when the key backs an agent).
  allowedTools: string[];
};

export type Session = {
  user: {
    id: string;
    email: string;
    role: UserRole;
  };
  expiresAt: Date;
  // Set when the request authenticated via an API key that backs an
  // agent. The MCP server uses this to filter tools/list and gate
  // tools/call.
  agent?: SessionAgent;
};

export async function getSession(req: NextRequest): Promise<Session | null> {
  const token = readSessionCookie(req);
  if (!token) return null;
  const verified = await verifySessionToken(token);
  if (!verified) return null;
  const { payload, expiresAt } = verified;
  return {
    user: { id: payload.sub, email: payload.email, role: payload.role },
    expiresAt,
  };
}
