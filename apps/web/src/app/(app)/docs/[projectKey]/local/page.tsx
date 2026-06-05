import { notFound, redirect } from "next/navigation";

import { LocalDocsWorkspace } from "@/components/features/docs/local-docs-workspace";
import { ErrorCode, isApiError } from "@/lib/api";
import { ProjectKeyField } from "@/lib/validations/project-schema";
import { getCurrentUser } from "@/server/auth";
import { getProjectByKey } from "@/server/projects";

export default async function ProjectLocalDocsPage({
  params,
}: {
  params: Promise<{ projectKey: string }>;
}) {
  const resolved = await params;
  const parsed = ProjectKeyField.safeParse(resolved.projectKey);
  if (!parsed.success) notFound();

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let project;
  try {
    project = await getProjectByKey(parsed.data, {
      userId: user.id,
      userRole: user.role,
    });
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  return <LocalDocsWorkspace project={project} />;
}
