CREATE TYPE "public"."install_job_log_stream" AS ENUM('stdout', 'stderr', 'system');--> statement-breakpoint
CREATE TYPE "public"."install_job_method" AS ENUM('process', 'service', 'docker');--> statement-breakpoint
CREATE TYPE "public"."install_job_status" AS ENUM('pending', 'running', 'succeeded', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "install_job_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"stream" "install_job_log_stream" NOT NULL,
	"data" text NOT NULL,
	"timestamp" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "install_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"host_id" uuid NOT NULL,
	"created_by" uuid,
	"method" "install_job_method" NOT NULL,
	"status" "install_job_status" DEFAULT 'pending' NOT NULL,
	"options" jsonb,
	"child_pid" text,
	"error" text,
	"started_at" timestamp,
	"finished_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "install_job_logs" ADD CONSTRAINT "install_job_logs_job_id_install_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."install_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "install_jobs" ADD CONSTRAINT "install_jobs_host_id_hosts_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."hosts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "install_jobs" ADD CONSTRAINT "install_jobs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;