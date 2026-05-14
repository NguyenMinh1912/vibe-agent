import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ProjectSettings } from "@/components/features/projects/settings/project-settings";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
import { getProjectById } from "@/server/projects";

export default async function ProjectSettingsPage({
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

  return (
    <div className="w-full space-y-6 p-6">
      <Link
        href={`/projects/${project.id}`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        Back to {project.name}
      </Link>

      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {project.name}
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage settings for this project, organized by category.
        </p>
      </header>

      <ProjectSettings project={project} />
    </div>
  );
}
