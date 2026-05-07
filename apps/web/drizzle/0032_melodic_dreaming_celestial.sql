ALTER TABLE "projects" ADD COLUMN "github_account_login" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "github_account_id" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "github_account_type" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "github_access_token" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "github_refresh_token" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "github_token_expires_at" timestamp;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "github_connected_at" timestamp;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "github_installation_id" text;