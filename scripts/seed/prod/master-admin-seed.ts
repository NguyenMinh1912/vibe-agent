import { randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";

import { users } from "@/lib/db/schema";

import type { SeedModule } from "../seed";

const SALT_ROUNDS = 12;
const ADMIN_EMAIL = "admin@vibe-agent.local";
const ADMIN_NAME = "Master Admin";

function generatePassword(): string {
  return randomBytes(18).toString("base64url");
}

const seed: SeedModule = {
  name: "prod-001-master-admin",
  async run(db) {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, ADMIN_EMAIL));

    if (existing.length > 0) {
      console.log(`  master admin already exists (${ADMIN_EMAIL}), skipping`);
      return;
    }

    const password = generatePassword();
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    await db.insert(users).values({
      email: ADMIN_EMAIL,
      name: ADMIN_NAME,
      role: "admin",
      passwordHash,
    });

    const banner = "=".repeat(60);
    console.log("");
    console.log(banner);
    console.log("  Master admin account created");
    console.log(banner);
    console.log(`  Email:    ${ADMIN_EMAIL}`);
    console.log(`  Password: ${password}`);
    console.log("");
    console.log("  Save this password now — it will not be shown again.");
    console.log("  Change it after first login.");
    console.log(banner);
    console.log("");
  },
};

export default seed;
