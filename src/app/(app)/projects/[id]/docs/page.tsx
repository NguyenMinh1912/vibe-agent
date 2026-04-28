import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DocsWorkspace } from "@/components/features/docs/docs-workspace";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { listDocs } from "@/server/docs";
import { getProjectById } from "@/server/projects";

export default async function ProjectDocsPage({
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

  const docs = await listDocs(project.id);

  return (
    <div className="space-y-4 p-6">
      <Link
        href={`/projects/${project.id}`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        Back to {project.name}
      </Link>

      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Docs</h1>
        <p className="text-sm text-muted-foreground">
          Notes and documentation for {project.name}.
        </p>
      </header>

      <DocsWorkspace projectId={project.id} initialDocs={docs} />
    </div>
  );
}
