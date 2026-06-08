CREATE TYPE "public"."provider_kind" AS ENUM('claude', 'codex');--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN "kind" "provider_kind" DEFAULT 'claude' NOT NULL;--> statement-breakpoint
-- Backfill: existing providers default to 'claude' (above). Mark the seeded
-- "Codex (default)" provider and any provider whose models are codex/gpt-*
-- as 'codex' so the new Claude/Codex grouping shows them correctly (VIBE-382).
UPDATE "ai_providers" SET "kind" = 'codex'
WHERE "name" = 'Codex (default)'
   OR "id" IN (
     SELECT DISTINCT "provider_id" FROM "provider_models" WHERE "name" LIKE 'gpt-%'
   );