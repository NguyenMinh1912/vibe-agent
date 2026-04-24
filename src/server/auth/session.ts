import "server-only";

import type { NextRequest } from "next/server";

import { readSessionCookie } from "./cookies";
import { verifySessionToken } from "./jwt";

export type UserRole = "admin" | "member";

export type Session = {
  user: {
    id: string;
    email: string;
    role: UserRole;
  };
  expiresAt: Date;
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
