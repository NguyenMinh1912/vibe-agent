import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { CircleHeaderActions } from "@/components/features/circles/circle-header-actions";
import { CircleIssuesPanel } from "@/components/features/circles/circle-issues-panel";
import { ErrorCode, isApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/date-format";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
import {
  getIssueCircleById,
  listIssuesInCircle,
} from "@/server/issue-circles";
import { getProjectById } from "@/server/projects";

const ParamsSchema = z.object({
  id: z.string().uuid(),
  circleId: z.string().uuid(),
});

export default async function CircleDetailPage({
  params,
}: {
  params: Promise<{ id: string; circleId: string }>;
}) {
  const resolved = await params;
  const parsed = ParamsSchema.safeParse(resolved);
  if (!parsed.success) notFound();

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let project;
  let circle;
  try {
    await assertCanAccessProject(user.id, user.role, parsed.data.id, "view");
    [project, circle] = await Promise.all([
      getProjectById(parsed.data.id),
      getIssueCircleById(parsed.data.circleId),
    ]);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  // Defend against guessed circle ids by checking the parent project. A
  // mismatch is a 404 rather than a 403 to avoid leaking circle existence.
  if (circle.projectId !== parsed.data.id) notFound();

  const { items: issues, total } = await listIssuesInCircle(circle.id, {
    page: 1,
    pageSize: 10,
  });

  return (
    <div className="space-y-6 p-6">
      <Link
        href={`/projects/${project.id}/circles`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        Circles
      </Link>

      <header className="space-y-2">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="truncate text-2xl font-semibold tracking-tight">
              {circle.name}
            </h1>
            {circle.description ? (
              <p className="text-sm text-muted-foreground">
                {circle.description}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              Created {formatDateTime(circle.createdAt)}
            </p>
          </div>
          <CircleHeaderActions projectId={project.id} circle={circle} />
        </div>
      </header>

      <CircleIssuesPanel
        project={project}
        circle={circle}
        initialIssues={issues}
        total={total}
      />
    </div>
  );
}
