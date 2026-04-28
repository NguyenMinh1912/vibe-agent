CREATE TABLE "global_terminals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"tmux_name" text NOT NULL,
	"cwd" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "global_terminals_tmux_name_unique" UNIQUE("tmux_name")
);
--> statement-breakpoint
ALTER TABLE "global_terminals" ADD CONSTRAINT "global_terminals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "global_terminals_user_id_idx" ON "global_terminals" USING btree ("user_id");