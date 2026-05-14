import "dotenv/config";

import { db } from "@/lib/db";
import { seeds as seedsTable } from "@/lib/db/schema";

import type { SeedModule } from "../seed";
import tenantBackfill from "./001-tenant-backfill";
import masterAdmin from "./master-admin-seed";

const ALL_SEEDS: SeedModule[] = [masterAdmin, tenantBackfill];

async function main() {
  const applied = await db.select({ name: seedsTable.name }).from(seedsTable);
  const appliedNames = new Set(applied.map((a) => a.name));

  let ran = 0;
  for (const seed of ALL_SEEDS) {
    if (appliedNames.has(seed.name)) {
      console.log(`[seed:prod] skip ${seed.name} (already applied)`);
      continue;
    }
    console.log(`[seed:prod] running ${seed.name}...`);
    await seed.run(db);
    await db.insert(seedsTable).values({ name: seed.name });
    console.log(`[seed:prod] done ${seed.name}`);
    ran++;
  }

  console.log(`[seed:prod] finished — ${ran} seed(s) applied`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[seed:prod] failed:", err);
    process.exit(1);
  });
