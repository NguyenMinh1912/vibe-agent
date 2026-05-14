import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { WorkflowDetailPanel } from "@/components/features/ci-cd/workflow-detail-panel";
import { ErrorCode, isApiError } from "@/lib/api";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
import { getWorkflow, listRuns } from "@/server/ci-cd";
import { getProjectById } from "@/server/projects";

const ParamsSchema = z.object({
  id: z.string().uuid(),
  workflowId: z.string().uuid(),
});

export default async function WorkflowDetailPage({
  params,
}: {
  params: Promise<{ id: string; workflowId: string }>;
}) {
  const resolved = await params;
  const parsed = ParamsSchema.safeParse(resolved);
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

  let workflow;
  try {
    workflow = await getWorkflow(parsed.data.workflowId);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  // Cross-project URL guard: a workflow under a different project must
  // 404 here rather than show up in someone else's CI/CD section.
  if (workflow.projectId !== project.id) notFound();

  const runs = await listRuns(workflow.id);

  return (
    <div className="space-y-6 p-6">
      <Link
        href={`/projects/${project.id}/ci-cd`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        Back to workflows
      </Link>

      <WorkflowDetailPanel
        projectId={project.id}
        workflow={workflow}
        initialRuns={runs}
      />
    </div>
  );
}
