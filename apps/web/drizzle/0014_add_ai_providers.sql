CREATE TABLE "ai_providers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"claude_config_dir" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_id" uuid NOT NULL,
	"name" text NOT NULL,
	"display_name" text NOT NULL,
	"context_window" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "provider_models_provider_id_name_unique" UNIQUE("provider_id","name")
);
--> statement-breakpoint
ALTER TABLE "provider_models" ADD CONSTRAINT "provider_models_provider_id_ai_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."ai_providers"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Backfill: create one provider per distinct claude_config_dir on existing
-- agents (so nothing is lost), plus a default provider so the agent form
-- always has at least one option even when the agents table is empty.
INSERT INTO "ai_providers" ("name", "claude_config_dir")
SELECT 'Claude — ' || COALESCE(d.claude_config_dir, 'default') AS name, d.claude_config_dir
FROM (SELECT DISTINCT claude_config_dir FROM "agents") d;
--> statement-breakpoint
INSERT INTO "ai_providers" ("name", "claude_config_dir")
SELECT 'Claude (default)', NULL
WHERE NOT EXISTS (SELECT 1 FROM "ai_providers" WHERE "claude_config_dir" IS NULL);
--> statement-breakpoint
-- Seed each provider with the three known Claude models (200k context).
INSERT INTO "provider_models" ("provider_id", "name", "display_name", "context_window")
SELECT p.id, m.name, m.display_name, 200000
FROM "ai_providers" p
CROSS JOIN (VALUES
  ('claude-opus-4-7', 'Claude Opus 4.7'),
  ('claude-sonnet-4-6', 'Claude Sonnet 4.6'),
  ('claude-haiku-4-5', 'Claude Haiku 4.5')
) AS m(name, display_name);
--> statement-breakpoint
-- Add the FK column on agents (nullable for backfill, then promoted to NOT NULL).
ALTER TABLE "agents" ADD COLUMN "ai_provider_id" uuid;
--> statement-breakpoint
UPDATE "agents" a
SET "ai_provider_id" = p.id
FROM "ai_providers" p
WHERE p.claude_config_dir IS NOT DISTINCT FROM a.claude_config_dir;
--> statement-breakpoint
-- Any agent that still lacks a provider (shouldn't happen, defensive) gets the default.
UPDATE "agents" a
SET "ai_provider_id" = (SELECT id FROM "ai_providers" WHERE claude_config_dir IS NULL LIMIT 1)
WHERE a.ai_provider_id IS NULL;
--> statement-breakpoint
ALTER TABLE "agents" ALTER COLUMN "ai_provider_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_ai_provider_id_ai_providers_id_fk" FOREIGN KEY ("ai_provider_id") REFERENCES "public"."ai_providers"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agents" DROP COLUMN "claude_config_dir";
