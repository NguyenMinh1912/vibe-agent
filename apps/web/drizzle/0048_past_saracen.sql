CREATE TABLE "cicd_event_log" (
	"event_id" text PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"host_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cicd_event_log" ADD CONSTRAINT "cicd_event_log_host_id_hosts_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."hosts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cicd_event_log_run_seq_unique" ON "cicd_event_log" USING btree ("run_id","seq");--> statement-breakpoint
CREATE INDEX "cicd_event_log_run_id_idx" ON "cicd_event_log" USING btree ("run_id");