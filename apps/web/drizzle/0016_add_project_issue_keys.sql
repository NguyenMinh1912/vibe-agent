-- Add Jira-style keys to projects and issues.
-- Strategy: add columns nullable, backfill from existing data, then enforce
-- NOT NULL + uniqueness.

ALTER TABLE "projects" ADD COLUMN "key" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "issue_sequence" integer NOT NULL DEFAULT 0;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "key" text;--> statement-breakpoint

-- Backfill project keys from name: first 4 alphanumeric uppercase chars,
-- with a numeric suffix appended on collision. Fall back to "PROJ" when the
-- name has too few alphanumeric characters.
DO $$
DECLARE
  proj RECORD;
  base_key text;
  candidate text;
  n int;
BEGIN
  FOR proj IN SELECT id, name FROM projects ORDER BY created_at ASC, id ASC LOOP
    base_key := UPPER(REGEXP_REPLACE(proj.name, '[^A-Za-z0-9]', '', 'g'));
    base_key := SUBSTRING(base_key FROM 1 FOR 4);
    IF base_key IS NULL OR LENGTH(base_key) < 2 THEN
      base_key := 'PROJ';
    END IF;
    candidate := base_key;
    n := 1;
    WHILE EXISTS (SELECT 1 FROM projects WHERE key = candidate) LOOP
      candidate := base_key || n::text;
      n := n + 1;
    END LOOP;
    UPDATE projects SET key = candidate WHERE id = proj.id;
  END LOOP;
END $$;--> statement-breakpoint

-- Backfill issue keys, numbered per-project in creation order.
WITH numbered AS (
  SELECT
    id,
    project_id,
    ROW_NUMBER() OVER (
      PARTITION BY project_id
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM issues
)
UPDATE issues
SET key = projects.key || '-' || numbered.rn::text
FROM numbered
JOIN projects ON projects.id = numbered.project_id
WHERE issues.id = numbered.id;--> statement-breakpoint

-- Seed each project's issue_sequence so the next allocated number won't
-- collide with the backfilled keys above.
UPDATE projects p
SET issue_sequence = COALESCE((
  SELECT COUNT(*)::int FROM issues WHERE project_id = p.id
), 0);--> statement-breakpoint

ALTER TABLE "projects" ALTER COLUMN "key" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_key_unique" UNIQUE ("key");--> statement-breakpoint

ALTER TABLE "issues" ALTER COLUMN "key" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_key_unique" UNIQUE ("key");
