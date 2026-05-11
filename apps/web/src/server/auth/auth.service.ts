import "server-only";

import { env } from "@/config/env";
import { ApiError } from "@/lib/api";
import type { User } from "@/lib/db/schema/users";
import type {
  LoginInput,
  PublicUser,
  RegisterInput,
} from "@/lib/validations/auth-schema";

import { signSessionToken } from "./jwt";
import { hashPassword, verifyPassword } from "./password";
import { findUserByEmail, insertUser } from "./user.repository";

export type Credentials = {
  user: PublicUser;
  token: string;
  expiresAt: Date;
};

function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    activeHostId: user.activeHostId ?? null,
  };
}

async function issueCredentials(user: User): Promise<Credentials> {
  const ttlSeconds = env.AUTH_SESSION_TTL_HOURS * 60 * 60;
  const { token, expiresAt } = await signSessionToken(
    { sub: user.id, email: user.email, role: user.role },
    ttlSeconds,
  );
  return { user: toPublicUser(user), token, expiresAt };
}

export async function registerUser(input: RegisterInput): Promise<Credentials> {
  const existing = await findUserByEmail(input.email);
  if (existing) {
    throw ApiError.conflict("An account with this email already exists");
  }
  const passwordHash = await hashPassword(input.password);
  const user = await insertUser({
    email: input.email,
    name: input.name,
    passwordHash,
  });
  return issueCredentials(user);
}

export async function loginUser(input: LoginInput): Promise<Credentials> {
  const user = await findUserByEmail(input.email);
  if (!user) throw ApiError.unauthorized("Invalid email or password");
  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) throw ApiError.unauthorized("Invalid email or password");
  return issueCredentials(user);
}
