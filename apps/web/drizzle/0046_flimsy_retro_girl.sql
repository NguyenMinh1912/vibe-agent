CREATE TYPE "public"."cicd_run_status" AS ENUM('pending', 'running', 'success', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."cicd_ssh_auth_type" AS ENUM('key', 'password');--> statement-breakpoint
CREATE TYPE "public"."cicd_step_status" AS ENUM('pending', 'running', 'success', 'failed', 'skipped', 'cancelled');--> statement-breakpoint
CREATE TABLE "cicd_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workflow_id" uuid NOT NULL,
	"status" "cicd_run_status" DEFAULT 'pending' NOT NULL,
	"branch_name" text NOT NULL,
	"worktree_path" text NOT NULL,
	"host_id" uuid,
	"exit_code" integer,
	"commit_sha" text,
	"files_changed" integer,
	"spec_snapshot" text NOT NULL,
	"triggered_by" uuid,
	"started_at" timestamp,
	"finished_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cicd_ssh_credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"host" text NOT NULL,
	"port" integer DEFAULT 22 NOT NULL,
	"user" text NOT NULL,
	"auth_type" "cicd_ssh_auth_type" NOT NULL,
	"secret_cipher" text NOT NULL,
	"secret_nonce" text NOT NULL,
	"fingerprint" text,
	"created_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cicd_step_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"step_index" integer NOT NULL,
	"step_id" text NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"status" "cicd_step_status" DEFAULT 'pending' NOT NULL,
	"exit_code" integer,
	"tmux_session_name" text,
	"log_path" text,
	"log_offset" bigint DEFAULT 0 NOT NULL,
	"started_at" timestamp,
	"finished_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "cicd_workflows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"spec" text NOT NULL,
	"spec_version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cicd_runs" ADD CONSTRAINT "cicd_runs_workflow_id_cicd_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."cicd_workflows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cicd_runs" ADD CONSTRAINT "cicd_runs_host_id_hosts_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."hosts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cicd_runs" ADD CONSTRAINT "cicd_runs_triggered_by_users_id_fk" FOREIGN KEY ("triggered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cicd_ssh_credentials" ADD CONSTRAINT "cicd_ssh_credentials_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cicd_ssh_credentials" ADD CONSTRAINT "cicd_ssh_credentials_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cicd_step_runs" ADD CONSTRAINT "cicd_step_runs_run_id_cicd_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."cicd_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cicd_workflows" ADD CONSTRAINT "cicd_workflows_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cicd_workflows" ADD CONSTRAINT "cicd_workflows_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cicd_ssh_credentials_project_name_unique" ON "cicd_ssh_credentials" USING btree ("project_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "cicd_step_runs_run_index_unique" ON "cicd_step_runs" USING btree ("run_id","step_index");--> statement-breakpoint
CREATE UNIQUE INDEX "cicd_workflows_project_name_unique" ON "cicd_workflows" USING btree ("project_id","name");