import "server-only";

import { and, eq, inArray, isNull } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  userDevices,
  type UserDevice,
} from "@/lib/db/schema/user-devices";

export type UpsertDeviceInput = {
  userId: string;
  token: string;
  platform?: UserDevice["platform"];
  userAgent?: string | null;
};

// Tokens are globally unique per Firebase install. If the same browser
// changes accounts the token already exists under a different user; the
// upsert below claims it for the current user (and clears any prior
// revocation) so notifications follow the active session.
export async function upsertDevice(
  input: UpsertDeviceInput,
): Promise<UserDevice> {
  const now = new Date();
  const [row] = await db
    .insert(userDevices)
    .values({
      userId: input.userId,
      token: input.token,
      platform: input.platform ?? "web",
      userAgent: input.userAgent ?? null,
      lastSeenAt: now,
      revokedAt: null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userDevices.token,
      set: {
        userId: input.userId,
        platform: input.platform ?? "web",
        userAgent: input.userAgent ?? null,
        lastSeenAt: now,
        revokedAt: null,
        updatedAt: now,
      },
    })
    .returning();
  if (!row) throw new Error("Failed to upsert user device");
  return row;
}

export async function listActiveTokensForUser(
  userId: string,
): Promise<UserDevice[]> {
  return db
    .select()
    .from(userDevices)
    .where(
      and(eq(userDevices.userId, userId), isNull(userDevices.revokedAt)),
    );
}

export async function hasActiveTokenForUser(
  userId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: userDevices.id })
    .from(userDevices)
    .where(
      and(eq(userDevices.userId, userId), isNull(userDevices.revokedAt)),
    )
    .limit(1);
  return rows.length > 0;
}

export async function revokeTokens(tokens: string[]): Promise<void> {
  if (tokens.length === 0) return;
  const now = new Date();
  await db
    .update(userDevices)
    .set({ revokedAt: now, updatedAt: now })
    .where(inArray(userDevices.token, tokens));
}

export async function revokeUserToken(
  userId: string,
  token: string,
): Promise<void> {
  const now = new Date();
  await db
    .update(userDevices)
    .set({ revokedAt: now, updatedAt: now })
    .where(
      and(eq(userDevices.userId, userId), eq(userDevices.token, token)),
    );
}

export async function revokeAllForUser(userId: string): Promise<void> {
  const now = new Date();
  await db
    .update(userDevices)
    .set({ revokedAt: now, updatedAt: now })
    .where(
      and(eq(userDevices.userId, userId), isNull(userDevices.revokedAt)),
    );
}
