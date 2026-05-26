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
 * Idempotent admin-user insert. The CLI operator is the system admin —
 * provision their workspace and mark onboarding complete in the same
 * transaction so login lands directly on /home instead of the onboarding
 * wizard (which would otherwise have no org to bind to and loop on the
 * workspace step).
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
    const orgSlug = workspaceSlug(name);
    const orgName = `${name}'s Workspace`;
    await sql.begin(async (tx) => {
      const [user] = await tx<{ id: string }[]>`
        INSERT INTO users (
          email, name, role, password_hash,
          onboarding_step, onboarding_completed_at
        )
        VALUES (
          ${input.email}, ${name}, 'admin', ${passwordHash},
          'done', NOW()
        )
        RETURNING id
      `;
      if (!user) throw new Error("Failed to insert admin user");
      const [org] = await tx<{ id: string }[]>`
        INSERT INTO organizations (name, slug)
        VALUES (${orgName}, ${orgSlug})
        RETURNING id
      `;
      if (!org) throw new Error("Failed to insert admin organization");
      await tx`
        INSERT INTO organization_members (organization_id, user_id, role)
        VALUES (${org.id}, ${user.id}, 'owner')
      `;
    });
    return { created: true, email: input.email, password };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

function generatePassword(): string {
  return randomBytes(18).toString("base64url");
}

// Mirrors `slugifyWorkspace` in apps/web/src/server/auth/slug.ts. Kept
// inline because apps/host can't import server-only modules from
// apps/web and the function is tiny.
function workspaceSlug(input: string): string {
  const MAX_LEN = 40;
  const stripped = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = stripped.length > 0 ? stripped.slice(0, MAX_LEN) : "workspace";
  const suffix = randomBytes(3).toString("hex");
  const room = Math.max(MAX_LEN - suffix.length - 1, 1);
  return `${base.slice(0, room)}-${suffix}`;
}
