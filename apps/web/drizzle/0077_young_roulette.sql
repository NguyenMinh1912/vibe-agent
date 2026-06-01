ALTER TYPE "public"."document_link_entity" ADD VALUE 'agent_issue_docs';--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "metadata" jsonb;