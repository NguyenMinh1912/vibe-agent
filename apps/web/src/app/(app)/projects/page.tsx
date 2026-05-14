import { redirect } from "next/navigation";

import { NewProjectButton } from "@/components/features/projects/new-project-button";
import { ProjectList } from "@/components/features/projects/project-list";
import { getCurrentUser } from "@/server/auth";
import { getAccessibleProjectIds } from "@/server/auth/access";
import { listProjects } from "@/server/projects";

export default async function ProjectsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const scope = await getAccessibleProjectIds(user.id, user.role);
  const { items, total } = await listProjects(
    { page: 1, pageSize: 50 },
    scope,
  );

  return (
    <div className="space-y-6 p-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Projects</h1>
          <p className="text-sm text-muted-foreground">
            {total === 0
              ? "No projects yet."
              : `${total} project${total === 1 ? "" : "s"}`}
          </p>
        </div>
        <NewProjectButton size="sm" />
      </header>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
          <p className="text-sm text-muted-foreground">
            Projects group related issues and Claude Code sessions.
          </p>
          <NewProjectButton size="sm" label="Create your first project" />
        </div>
      ) : (
        <ProjectList projects={items} />
      )}
    </div>
  );
}
