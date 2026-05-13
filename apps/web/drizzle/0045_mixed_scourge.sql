CREATE TYPE "public"."user_device_platform" AS ENUM('web', 'ios', 'android');--> statement-breakpoint
ALTER TYPE "public"."notification_channel" ADD VALUE 'fcm';--> statement-breakpoint
CREATE TABLE "user_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"platform" "user_device_platform" DEFAULT 'web' NOT NULL,
	"user_agent" text,
	"last_seen_at" timestamp DEFAULT now() NOT NULL,
	"revoked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_devices" ADD CONSTRAINT "user_devices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_devices_token_idx" ON "user_devices" USING btree ("token");--> statement-breakpoint
CREATE INDEX "user_devices_user_active_idx" ON "user_devices" USING btree ("user_id","revoked_at");