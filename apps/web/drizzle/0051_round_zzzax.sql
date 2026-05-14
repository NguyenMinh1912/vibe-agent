CREATE TYPE "public"."organization_member_role" AS ENUM('owner', 'admin', 'member');--> statement-breakpoint
CREATE TYPE "public"."project_member_role" AS ENUM('admin', 'editor', 'viewer');--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "organization_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "organization_member_role" DEFAULT 'member' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "project_member_role" DEFAULT 'editor' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "organization_members_org_user_idx" ON "organization_members" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "organization_members_user_id_idx" ON "organization_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_members_project_user_idx" ON "project_members" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "project_members_user_id_idx" ON "project_members" USING btree ("user_id");--> statement-breakpoint

-- VIBE-164: backfill existing rows into a single "Default Organization"
-- so cutover preserves access for every existing user/project.

-- 1) Seed the default org (idempotent: ON CONFLICT skip).
INSERT INTO "organizations" ("name", "slug")
VALUES ('Default Organization', 'default')
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint

-- 2) Add organization_id to projects as NULLABLE, backfill, then enforce NOT NULL.
ALTER TABLE "projects" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
UPDATE "projects"
SET "organization_id" = (SELECT "id" FROM "organizations" WHERE "slug" = 'default')
WHERE "organization_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint

-- 3) Every existing user becomes a member of the default org. The oldest
-- user (lowest created_at) becomes 'owner' so there is at least one.
INSERT INTO "organization_members" ("organization_id", "user_id", "role")
SELECT
  (SELECT "id" FROM "organizations" WHERE "slug" = 'default'),
  "users"."id",
  CASE
    WHEN "users"."id" = (SELECT "id" FROM "users" ORDER BY "created_at" ASC, "id" ASC LIMIT 1)
    THEN 'owner'::"organization_member_role"
    ELSE 'member'::"organization_member_role"
  END
FROM "users"
ON CONFLICT ("organization_id", "user_id") DO NOTHING;
--> statement-breakpoint

-- 4) Zero-disruption project ACL backfill: every existing user becomes
-- 'admin' on every existing project. New projects created after this
-- migration get only their creator as a member.
INSERT INTO "project_members" ("project_id", "user_id", "role")
SELECT "projects"."id", "users"."id", 'admin'::"project_member_role"
FROM "projects" CROSS JOIN "users"
ON CONFLICT ("project_id", "user_id") DO NOTHING;
