import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { IssueList } from "@/components/features/issues/issue-list";
import { NewIssueButton } from "@/components/features/issues/new-issue-button";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { listIssues } from "@/server/issues";
import { getProjectById } from "@/server/projects";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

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
    projectId: project.id,
    page: 1,
    pageSize: 100,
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
        <h1 className="text-2xl font-semibold tracking-tight">
          {project.name}
        </h1>
        <p className="font-mono text-sm text-muted-foreground">
          {project.repoPath}
        </p>
        <p className="text-xs text-muted-foreground">
          Created {dateFormat.format(new Date(project.createdAt))}
        </p>
      </header>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Issues</h2>
            <p className="text-sm text-muted-foreground">
              {total === 0
                ? "No issues yet."
                : `${total} issue${total === 1 ? "" : "s"}`}
            </p>
          </div>
          <NewIssueButton projectId={project.id} size="sm" />
        </div>

        {issues.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-10 text-center">
            <p className="text-sm text-muted-foreground">
              Issues track units of work in this project.
            </p>
            <NewIssueButton
              projectId={project.id}
              size="sm"
              label="Create your first issue"
            />
          </div>
        ) : (
          <IssueList issues={issues} />
        )}
      </section>
    </div>
  );
}
