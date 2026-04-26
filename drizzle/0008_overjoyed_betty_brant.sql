CREATE TYPE "public"."comment_actor_type" AS ENUM('user', 'agent');--> statement-breakpoint
ALTER TABLE "comments" ALTER COLUMN "author_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "actor_type" "comment_actor_type" DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "agent_id" uuid;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;