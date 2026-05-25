ALTER TABLE "mcp_servers" ADD COLUMN "auth_kind" text DEFAULT 'headers' NOT NULL;--> statement-breakpoint
ALTER TABLE "mcp_servers" ADD COLUMN "oauth_metadata" jsonb;--> statement-breakpoint
ALTER TABLE "mcp_servers" ADD COLUMN "oauth_client_encrypted" jsonb;--> statement-breakpoint
ALTER TABLE "mcp_servers" ADD COLUMN "oauth_tokens_encrypted" jsonb;--> statement-breakpoint
ALTER TABLE "mcp_servers" ADD COLUMN "oauth_connected_at" timestamp;--> statement-breakpoint
ALTER TABLE "mcp_servers" ADD COLUMN "oauth_connected_subject" text;