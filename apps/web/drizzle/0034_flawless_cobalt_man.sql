CREATE TYPE "public"."document_link_entity" AS ENUM('project', 'issue', 'document');--> statement-breakpoint
CREATE TYPE "public"."document_type" AS ENUM('md', 'json', 'html');--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "document_type" DEFAULT 'md' NOT NULL,
	"link_entity" "document_link_entity" NOT NULL,
	"link_id" uuid NOT NULL,
	"parent_id" uuid,
	"title" text NOT NULL,
	"content" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_parent_id_documents_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "documents_link_idx" ON "documents" USING btree ("link_entity","link_id");--> statement-breakpoint
CREATE INDEX "documents_parent_id_idx" ON "documents" USING btree ("parent_id");