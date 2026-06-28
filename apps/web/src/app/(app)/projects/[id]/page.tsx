import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ProjectIssuesPanel } from "@/components/features/issues/project-issues-panel";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getCurrentUser } from "@/server/auth";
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
    project = await getProjectById(parsed.data.id, {
      userId: user.id,
      userRole: user.role,
    });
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

      <ProjectIssuesPanel
        project={project}
        initialIssues={issues}
        total={total}
      />
    </div>
  );
}
