CREATE TYPE "public"."agent_runtime" AS ENUM('sdk', 'cli');--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "agent_runtime" "agent_runtime" DEFAULT 'sdk' NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "runtime" "agent_runtime" DEFAULT 'sdk' NOT NULL;