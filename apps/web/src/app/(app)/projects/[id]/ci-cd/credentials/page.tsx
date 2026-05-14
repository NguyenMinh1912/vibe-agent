import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { SshCredentialsPanel } from "@/components/features/ci-cd/ssh-credentials-panel";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
import { listSshCredentials } from "@/server/ci-cd";
import { getProjectById } from "@/server/projects";

export default async function CiCdCredentialsPage({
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

  const credentials = await listSshCredentials(project.id);

  return (
    <div className="space-y-6 p-6">
      <Link
        href={`/projects/${project.id}/ci-cd`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        Back to CI/CD
      </Link>

      <header className="space-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded bg-muted px-2 py-0.5 font-mono text-sm text-muted-foreground">
            {project.key}
          </span>
          <h1 className="truncate text-2xl font-semibold tracking-tight">
            CI/CD credentials
          </h1>
        </div>
        <p className="text-sm text-muted-foreground">
          SSH credentials for the CI/CD ssh step type. Referenced by name from
          workflow YAML.
        </p>
      </header>

      <SshCredentialsPanel
        projectId={project.id}
        initialCredentials={credentials}
      />
    </div>
  );
}
