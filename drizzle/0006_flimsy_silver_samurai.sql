CREATE TYPE "public"."agent_execution_mode" AS ENUM('plan', 'execute', 'ask');--> statement-breakpoint
CREATE TABLE "agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"model" text NOT NULL,
	"execution_mode" "agent_execution_mode" NOT NULL,
	"prompt_template" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
