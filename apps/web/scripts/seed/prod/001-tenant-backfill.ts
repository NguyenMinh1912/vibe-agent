import { isNull, sql } from "drizzle-orm";

import {
  organizationMembers,
  organizations,
  projectMembers,
  projects,
  users,
} from "@/lib/db/schema";

import type { SeedModule } from "../seed";

const DEFAULT_ORG_SLUG = "default";
const DEFAULT_ORG_NAME = "Default Organization";

// VIBE-164: backfill the multi-tenancy tables for any data that existed
// before per-org isolation was introduced. The schema migration leaves
// `projects.organization_id` nullable on purpose so this seed can run
// after migrations without violating constraints. Once this seed has
// completed in prod, a follow-up migration can tighten the column to
// NOT NULL.
const seed: SeedModule = {
  name: "prod-001-tenant-backfill",
  async run(db) {
    // 1) Ensure the Default Organization exists.
    await db
      .insert(organizations)
      .values({ name: DEFAULT_ORG_NAME, slug: DEFAULT_ORG_SLUG })
      .onConflictDoNothing({ target: organizations.slug });

    const [defaultOrg] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(sql`${organizations.slug} = ${DEFAULT_ORG_SLUG}`)
      .limit(1);
    if (!defaultOrg) throw new Error("Default organization not seeded");
    const defaultOrgId = defaultOrg.id;

    // 2) Backfill any project that predates org isolation.
    await db
      .update(projects)
      .set({ organizationId: defaultOrgId })
      .where(isNull(projects.organizationId));

    // 3) Every existing user joins the default org. The oldest user
    // (by created_at, id) becomes owner so there's always one.
    await db.execute(sql`
      INSERT INTO "organization_members" ("organization_id", "user_id", "role")
      SELECT
        ${defaultOrgId}::uuid,
        "users"."id",
        CASE
          WHEN "users"."id" = (
            SELECT "id" FROM "users"
            ORDER BY "created_at" ASC, "id" ASC
            LIMIT 1
          )
          THEN 'owner'::"organization_member_role"
          ELSE 'member'::"organization_member_role"
        END
      FROM "users"
      ON CONFLICT ("organization_id", "user_id") DO NOTHING
    `);

    // 4) Zero-disruption project ACL backfill: every existing user
    // becomes 'admin' on every existing project so cutover preserves
    // the visibility users had before tenancy. Projects created after
    // the seed (via createProject) get only the creator as a member.
    await db.execute(sql`
      INSERT INTO "project_members" ("project_id", "user_id", "role")
      SELECT "projects"."id", "users"."id", 'admin'::"project_member_role"
      FROM "projects" CROSS JOIN "users"
      ON CONFLICT ("project_id", "user_id") DO NOTHING
    `);
  },
};

export default seed;
