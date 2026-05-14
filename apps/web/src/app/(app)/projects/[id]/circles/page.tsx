import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CirclesIndexPanel } from "@/components/features/circles/circles-index-panel";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
import { listIssueCircles } from "@/server/issue-circles";
import { getProjectById } from "@/server/projects";

export default async function CirclesIndexPage({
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

  const circles = await listIssueCircles(parsed.data.id);

  return (
    <div className="space-y-6 p-6">
      <Link
        href={`/projects/${project.id}`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        {project.name}
      </Link>

      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Circles</h1>
        <p className="text-sm text-muted-foreground">
          Group related issues into reusable collections.
        </p>
      </header>

      <CirclesIndexPanel projectId={project.id} initialCircles={circles} />
    </div>
  );
}
