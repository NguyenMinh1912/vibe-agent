import Link from "next/link";

import { IssueList } from "@/components/features/issues/issue-list";
import { NewIssueButton } from "@/components/features/issues/new-issue-button";
import { Button } from "@/components/ui/button";
import { listIssues } from "@/server/issues";
import { listProjects } from "@/server/projects";

export default async function IssuesPage() {
  const { items: projects } = await listProjects({ page: 1, pageSize: 100 });

  const groups = await Promise.all(
    projects.map(async (project) => {
      const { items, total } = await listIssues({
        projectId: project.id,
        page: 1,
        pageSize: 100,
      });
      return { project, issues: items, total };
    }),
  );

  const totalIssues = groups.reduce((sum, g) => sum + g.total, 0);

  return (
    <div className="space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-lg font-semibold tracking-tight">Issues</h1>
        <p className="text-sm text-muted-foreground">
          {projects.length === 0
            ? "No projects yet."
            : totalIssues === 0
              ? "No issues yet."
              : `${totalIssues} issue${totalIssues === 1 ? "" : "s"} across ${projects.length} project${projects.length === 1 ? "" : "s"}`}
        </p>
      </header>

      {projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
          <p className="text-sm text-muted-foreground">
            Create a project before adding issues.
          </p>
          <Button asChild size="sm">
            <Link href="/projects">Go to projects</Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-8">
          {groups.map(({ project, issues, total }) => (
            <section key={project.id} className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Link
                    href={`/projects/${project.id}`}
                    className="text-base font-semibold tracking-tight transition-colors hover:text-foreground"
                  >
                    {project.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {total === 0
                      ? "No issues"
                      : `${total} issue${total === 1 ? "" : "s"}`}
                  </p>
                </div>
                <NewIssueButton
                  projectId={project.id}
                  size="sm"
                  variant="outline"
                />
              </div>

              {issues.length === 0 ? (
                <p className="rounded-md border border-dashed border-border/60 bg-muted/10 px-4 py-6 text-center text-sm text-muted-foreground">
                  No issues yet.
                </p>
              ) : (
                <IssueList issues={issues} />
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
