import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ProjectIssuesPanel } from "@/components/features/issues/project-issues-panel";
import { ProjectPreviewButton } from "@/components/features/projects/project-preview-button";
import { ErrorCode, isApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/date-format";
import { IdSchema } from "@/lib/validations/common";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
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

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let project;
  try {
    await assertCanAccessProject(user.id, user.role, parsed.data.id, "view");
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
    <div className="flex min-h-full flex-col gap-5 p-4 sm:gap-6 sm:p-6">
      <Link
        href="/projects"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        All projects
      </Link>

      <header className="space-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded bg-muted px-2 py-0.5 font-mono text-sm text-muted-foreground">
            {project.key}
          </span>
          <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight sm:text-2xl">
            {project.name}
          </h1>
          <div className="ml-auto flex items-center gap-1">
            <ProjectPreviewButton project={project} />
          </div>
        </div>
        <p className="break-all font-mono text-xs text-muted-foreground sm:text-sm">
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
