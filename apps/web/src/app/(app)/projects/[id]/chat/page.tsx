import { redirect } from "next/navigation";
import { notFound } from "next/navigation";

import { ProjectChatLayout } from "@/components/features/chat/project-chat-layout";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
import { listIssues } from "@/server/issues";
import { getProjectById } from "@/server/projects";

export default async function ProjectChatPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const resolved = await params;
  const parsed = IdSchema.safeParse(resolved);
  if (!parsed.success) notFound();

  let project;
  try {
    await assertCanAccessProject(user.id, user.role, parsed.data.id, "view");
    project = await getProjectById(parsed.data.id);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  const { items: conversations } = await listIssues({
    projectId: project.id,
    page: 1,
    pageSize: 100,
    kind: "conversation",
  });

  return (
    <ProjectChatLayout project={project} initialConversations={conversations} />
  );
}
