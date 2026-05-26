import { randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import postgres from "postgres";

const SALT_ROUNDS = 12;

export type AdminSeedInput = {
  databaseUrl: string;
  email: string;
  /** If null, a 24-char password is generated and returned. */
  password: string | null;
  name?: string;
};

export type AdminSeedResult = {
  /** True when this call inserted the row. False if the email already existed. */
  created: boolean;
  email: string;
  /**
   * Plaintext password — populated when the caller passed one OR when we
   * generated one. Caller is responsible for printing it once.
   */
  password: string;
};

/**
 * Idempotent admin-user insert. Mirrors the schema used by
 * `apps/web/scripts/seed/prod/master-admin-seed.ts` so the resulting
 * row is interchangeable with what the prod seed would create.
 */
export async function seedAdminUser(
  input: AdminSeedInput,
): Promise<AdminSeedResult> {
  const password = input.password ?? generatePassword();
  const name = input.name ?? "Admin";
  const sql = postgres(input.databaseUrl, {
    max: 1,
    idle_timeout: 5,
    connect_timeout: 10,
  });
  try {
    const existing = await sql<{ id: string }[]>`
      SELECT id FROM users WHERE email = ${input.email}
    `;
    if (existing.length > 0) {
      return { created: false, email: input.email, password };
    }
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    await sql`
      INSERT INTO users (email, name, role, password_hash)
      VALUES (${input.email}, ${name}, 'admin', ${passwordHash})
    `;
    return { created: true, email: input.email, password };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

function generatePassword(): string {
  return randomBytes(18).toString("base64url");
}
