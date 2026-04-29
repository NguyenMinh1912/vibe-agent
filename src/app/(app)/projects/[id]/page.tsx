import { BookOpen, ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ProjectIssuesPanel } from "@/components/features/issues/project-issues-panel";
import { Button } from "@/components/ui/button";
import { ErrorCode, isApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/date-format";
import { IdSchema } from "@/lib/validations/common";
import { listIssues } from "@/server/issues";
import { getProjectById } from "@/server/projects";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolved = await params;
  const parsed = IdSchema.safeParse(resolved);
  if (!parsed.success) notFound();

  let project;
  try {
    project = await getProjectById(parsed.data.id);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  const { items: issues, total } = await listIssues({
    projectId: parsed.data.id,
    page: 1,
    pageSize: 10,
  });

  return (
    <div className="space-y-6 p-6">
      <Link
        href="/projects"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        All projects
      </Link>

      <header className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="rounded bg-muted px-2 py-0.5 font-mono text-sm text-muted-foreground">
              {project.key}
            </span>
            <h1 className="truncate text-2xl font-semibold tracking-tight">
              {project.name}
            </h1>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href={`/projects/${project.id}/docs`}>
              <BookOpen className="size-4" />
              Docs
            </Link>
          </Button>
        </div>
        <p className="font-mono text-sm text-muted-foreground">
          {project.repoPath}
        </p>
        <p className="text-xs text-muted-foreground">
          Created {formatDateTime(project.createdAt)}
        </p>
      </header>

      <ProjectIssuesPanel
        project={project}
        initialIssues={issues}
        total={total}
      />
    </div>
  );
}
