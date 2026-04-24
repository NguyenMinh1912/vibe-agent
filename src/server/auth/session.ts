import "server-only";

import type { NextRequest } from "next/server";

export type UserRole = "admin" | "member";

export type Session = {
  user: {
    id: string;
    email: string;
    role: UserRole;
  };
  expiresAt: Date;
};

/**
 * Resolve the current session from a request.
 *
 * This is a stub. Plug in your auth provider of choice (NextAuth, Clerk,
 * Lucia, custom JWT, etc.) and return a Session or null.
 */
export async function getSession(req: NextRequest): Promise<Session | null> {
  // TODO: integrate real auth. Example shape:
  //   const token = req.cookies.get("session")?.value;
  //   const payload = await verifyJwt(token);
  //   return payload ? { user: payload.user, expiresAt: payload.exp } : null;
  void req;
  return null;
}
