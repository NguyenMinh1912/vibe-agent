ALTER TABLE "agents" ADD COLUMN "mcp_allowed_tools" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "mcp_api_key_id" uuid;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "mcp_token" text;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_mcp_api_key_id_api_keys_id_fk" FOREIGN KEY ("mcp_api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE set null ON UPDATE no action;