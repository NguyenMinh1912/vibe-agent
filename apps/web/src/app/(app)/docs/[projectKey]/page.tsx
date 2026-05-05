import { notFound } from "next/navigation";

import { DocsWorkspace } from "@/components/features/docs/docs-workspace";
import { ErrorCode, isApiError } from "@/lib/api";
import { ProjectKeyField } from "@/lib/validations/project-schema";
import { readProjectDocs } from "@/server/docs";
import { getProjectByKey } from "@/server/projects";

export default async function ProjectDocsPage({
  params,
}: {
  params: Promise<{ projectKey: string }>;
}) {
  const resolved = await params;
  const parsed = ProjectKeyField.safeParse(resolved.projectKey);
  if (!parsed.success) notFound();

  let project;
  try {
    project = await getProjectByKey(parsed.data);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  const pages = await readProjectDocs(project.repoPath);

  return <DocsWorkspace project={project} pages={pages} />;
}
