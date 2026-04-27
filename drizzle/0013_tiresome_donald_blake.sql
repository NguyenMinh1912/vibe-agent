ALTER TABLE "agents" ADD COLUMN "claude_config_dir" text;--> statement-breakpoint
ALTER TABLE "projects" DROP COLUMN "claude_config_dir";