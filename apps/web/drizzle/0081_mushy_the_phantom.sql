ALTER TYPE "public"."agent_runtime" ADD VALUE 'codex';--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN "codex_home" text;