import { redirect } from "next/navigation";
import { notFound } from "next/navigation";

import { ProjectChatLayout } from "@/components/features/chat/project-chat-layout";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { listAgents } from "@/server/agents";
import { getCurrentUser } from "@/server/auth";
import { listProjectConversations } from "@/server/chat";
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
    project = await getProjectById(parsed.data.id);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  const [{ items: agents }, conversations] = await Promise.all([
    listAgents({ page: 1, pageSize: 100 }),
    listProjectConversations(project.id, user.id),
  ]);

  return (
    <ProjectChatLayout
      projectId={project.id}
      agents={agents}
      initialConversations={conversations}
    />
  );
}
