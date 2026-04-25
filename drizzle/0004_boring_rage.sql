CREATE TYPE "public"."session_kind" AS ENUM('agent', 'preview');--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "preview_script" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "kind" "session_kind" DEFAULT 'agent' NOT NULL;