CREATE TYPE "public"."agent_run_status" AS ENUM('idle', 'running', 'succeeded', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "session_agent_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"event" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "agent_claude_session_id" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "agent_model" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "agent_mode" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "agent_run_status" "agent_run_status" DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE "session_agent_events" ADD CONSTRAINT "session_agent_events_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;