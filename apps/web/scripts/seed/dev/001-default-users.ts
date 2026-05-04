import bcrypt from "bcryptjs";
import { inArray } from "drizzle-orm";

import { users } from "@/lib/db/schema";
import { DEV_SEED_USERS } from "@/lib/dev/seed-users";

import type { SeedModule } from "../seed";

const SALT_ROUNDS = 12;

const seed: SeedModule = {
  name: "001-default-users",
  async run(db) {
    const emails = DEV_SEED_USERS.map((u) => u.email);
    const existing = await db
      .select({ email: users.email })
      .from(users)
      .where(inArray(users.email, emails));
    const existingEmails = new Set(existing.map((r) => r.email));

    const toInsert = await Promise.all(
      DEV_SEED_USERS.filter((u) => !existingEmails.has(u.email)).map(
        async (u) => ({
          email: u.email,
          name: u.name,
          role: u.role,
          passwordHash: await bcrypt.hash(u.password, SALT_ROUNDS),
        }),
      ),
    );

    if (toInsert.length === 0) {
      console.log("  no new users to insert");
      return;
    }

    await db.insert(users).values(toInsert);
    console.log(`  inserted ${toInsert.length} users`);
  },
};

export default seed;
