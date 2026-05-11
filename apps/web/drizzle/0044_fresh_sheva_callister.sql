CREATE TYPE "public"."comment_type" AS ENUM('comment', 'agent_question_comment');--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "type" "comment_type" DEFAULT 'comment' NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "data" text;