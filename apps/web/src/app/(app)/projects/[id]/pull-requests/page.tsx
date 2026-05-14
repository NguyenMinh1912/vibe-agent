import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ProjectPullRequestsPanel } from "@/components/features/pull-requests/project-pull-requests-panel";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
import {
  getHostClient,
  getHostContextForUser,
  withHostContext,
} from "@/server/host";
import { getProjectById } from "@/server/projects";

const PAGE_SIZE = 20;

export default async function ProjectPullRequestsPage({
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

  let initialItems: Awaited<
    ReturnType<ReturnType<typeof getHostClient>["listProjectPullRequests"]>
  >["items"] = [];
  let initialTotal = 0;
  let initialError: string | null = null;
  if (project.github.connected) {
    try {
      const ctx = await getHostContextForUser(user.id);
      const result = await withHostContext(ctx, () =>
        ctx.client.listProjectPullRequests(project.id, {
          page: 1,
          pageSize: PAGE_SIZE,
          state: "open",
        }),
      );
      initialItems = result.items;
      initialTotal = result.total;
    } catch (err) {
      initialError =
        err instanceof Error ? err.message : "Failed to load pull requests";
    }
  }

  return (
    <div className="space-y-6 p-6">
      <Link
        href={`/projects/${project.id}`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        Back to {project.name}
      </Link>

      <header className="space-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded bg-muted px-2 py-0.5 font-mono text-sm text-muted-foreground">
            {project.key}
          </span>
          <h1 className="truncate text-2xl font-semibold tracking-tight">
            Pull requests
          </h1>
        </div>
        <p className="text-sm text-muted-foreground">
          GitHub pull requests for{" "}
          <span className="font-mono text-xs">{project.repoPath}</span>
        </p>
      </header>

      <ProjectPullRequestsPanel
        project={project}
        initialItems={initialItems}
        initialTotal={initialTotal}
        initialError={initialError}
        pageSize={PAGE_SIZE}
      />
    </div>
  );
}
