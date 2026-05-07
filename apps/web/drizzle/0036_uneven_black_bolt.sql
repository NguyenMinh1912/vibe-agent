CREATE TYPE "public"."issue_kind" AS ENUM('issue', 'conversation');--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "kind" "issue_kind" DEFAULT 'issue' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "issue_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_conversations_issue_id_idx" ON "chat_conversations" USING btree ("issue_id");