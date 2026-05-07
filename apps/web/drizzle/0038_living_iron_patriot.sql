CREATE TYPE "public"."notification_actor_type" AS ENUM('user', 'agent', 'system');--> statement-breakpoint
CREATE TYPE "public"."notification_channel" AS ENUM('websocket');--> statement-breakpoint
CREATE TYPE "public"."notification_subject_type" AS ENUM('issue', 'comment', 'session', 'project');--> statement-breakpoint
CREATE TYPE "public"."notification_target_status" AS ENUM('pending', 'delivered', 'failed', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."notification_type" AS ENUM('comment_created', 'comment_mention', 'session_succeeded', 'session_failed');--> statement-breakpoint
CREATE TABLE "notification_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"channel" "notification_channel" DEFAULT 'websocket' NOT NULL,
	"status" "notification_target_status" DEFAULT 'pending' NOT NULL,
	"read_at" timestamp,
	"delivered_at" timestamp,
	"error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "notification_type" NOT NULL,
	"actor_type" "notification_actor_type" DEFAULT 'user' NOT NULL,
	"actor_id" uuid,
	"subject_type" "notification_subject_type" NOT NULL,
	"subject_id" uuid NOT NULL,
	"project_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_targets" ADD CONSTRAINT "notification_targets_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_targets" ADD CONSTRAINT "notification_targets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_targets_user_created_idx" ON "notification_targets" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notification_targets_user_unread_idx" ON "notification_targets" USING btree ("user_id","read_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_targets_unique_idx" ON "notification_targets" USING btree ("notification_id","user_id","channel");--> statement-breakpoint
CREATE INDEX "notifications_created_at_idx" ON "notifications" USING btree ("created_at");