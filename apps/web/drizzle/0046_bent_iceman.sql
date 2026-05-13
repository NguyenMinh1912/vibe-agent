CREATE TYPE "public"."pr_creation_status" AS ENUM('idle', 'pending', 'failed');--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "pr_creation_status" "pr_creation_status" DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "pr_creation_error" text;