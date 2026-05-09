CREATE TABLE "issue_circle_issues" (
	"circle_id" uuid NOT NULL,
	"issue_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "issue_circle_issues_circle_id_issue_id_pk" PRIMARY KEY("circle_id","issue_id")
);
--> statement-breakpoint
CREATE TABLE "issue_circles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue_circle_issues" ADD CONSTRAINT "issue_circle_issues_circle_id_issue_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."issue_circles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_circle_issues" ADD CONSTRAINT "issue_circle_issues_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_circles" ADD CONSTRAINT "issue_circles_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_circle_issues_issue_id_idx" ON "issue_circle_issues" USING btree ("issue_id");--> statement-breakpoint
CREATE INDEX "issue_circles_project_id_idx" ON "issue_circles" USING btree ("project_id");