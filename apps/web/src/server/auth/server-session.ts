import "server-only";

import { cookies } from "next/headers";

import { env } from "@/config/env";
import type { User } from "@/lib/db/schema/users";
import type { PublicUser } from "@/lib/validations/auth-schema";

import { verifySessionToken } from "./jwt";
import { findUserById } from "./user.repository";

function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    activeHostId: user.activeHostId ?? null,
  };
}

/**
 * Read the current user from cookies in a Server Component / Server Action.
 * Returns the fresh DB row (not just JWT claims) so UI reflects role/name changes.
 */
export async function getCurrentUser(): Promise<PublicUser | null> {
  const store = await cookies();
  const token = store.get(env.AUTH_SESSION_COOKIE)?.value;
  if (!token) return null;
  const verified = await verifySessionToken(token);
  if (!verified) return null;
  const user = await findUserById(verified.payload.sub);
  return user ? toPublicUser(user) : null;
}
