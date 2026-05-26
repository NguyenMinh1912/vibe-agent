import "server-only";

import { env } from "@/config/env";
import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { organizationMembers } from "@/lib/db/schema/organization-members";
import { organizations } from "@/lib/db/schema/organizations";
import { users, type User } from "@/lib/db/schema/users";
import type {
  LoginInput,
  PublicUser,
  RegisterInput,
} from "@/lib/validations/auth-schema";

import { signSessionToken } from "./jwt";
import { hashPassword, verifyPassword } from "./password";
import { slugifyWorkspace } from "./slug";
import { findUserByEmail } from "./user.repository";

export type Credentials = {
  user: PublicUser;
  token: string;
  expiresAt: Date;
};

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    activeHostId: user.activeHostId ?? null,
    onboardingStep: user.onboardingStep ?? null,
    onboardingCompletedAt: user.onboardingCompletedAt
      ? user.onboardingCompletedAt.toISOString()
      : null,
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

// Each new user gets a personal organization on register so the rest of
// the app — projects, issues, etc. — can rely on every authed user
// belonging to at least one org. The user is its owner.
async function createUserWithDefaultOrg(input: {
  email: string;
  name: string;
  passwordHash: string;
}): Promise<User> {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email: input.email,
        name: input.name,
        passwordHash: input.passwordHash,
        onboardingStep: "welcome",
      })
      .returning();
    if (!user) throw new Error("Failed to insert user");

    const [org] = await tx
      .insert(organizations)
      .values({
        name: `${input.name}'s Workspace`,
        slug: slugifyWorkspace(input.name),
      })
      .returning();
    if (!org) throw new Error("Failed to insert organization");

    await tx.insert(organizationMembers).values({
      organizationId: org.id,
      userId: user.id,
      role: "owner",
    });

    return user;
  });
}

// Recovery path for users whose default org row is missing — e.g. pre-VIBE-167
// accounts that were never auto-provisioned, or accounts whose org was
// deleted out from under them. Without this, the workspace onboarding step
// bounces to /home, which bounces back to /onboarding/workspace, causing an
// infinite browser redirect (VIBE-237).
export async function provisionDefaultOrganization(input: {
  userId: string;
  name: string;
}): Promise<string> {
  return db.transaction(async (tx) => {
    const [org] = await tx
      .insert(organizations)
      .values({
        name: `${input.name}'s Workspace`,
        slug: slugifyWorkspace(input.name),
      })
      .returning();
    if (!org) throw new Error("Failed to insert organization");

    await tx.insert(organizationMembers).values({
      organizationId: org.id,
      userId: input.userId,
      role: "owner",
    });

    return org.id;
  });
}

export async function registerUser(input: RegisterInput): Promise<Credentials> {
  const existing = await findUserByEmail(input.email);
  if (existing) {
    throw ApiError.conflict("An account with this email already exists");
  }
  const passwordHash = await hashPassword(input.password);
  const user = await createUserWithDefaultOrg({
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
