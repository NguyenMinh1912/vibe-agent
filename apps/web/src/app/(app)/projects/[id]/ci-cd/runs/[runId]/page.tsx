import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { RunDetailPanel } from "@/components/features/ci-cd/run-detail-panel";
import { ErrorCode, isApiError } from "@/lib/api";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
import { getRun } from "@/server/ci-cd";
import { getProjectById } from "@/server/projects";

const ParamsSchema = z.object({
  id: z.string().uuid(),
  runId: z.string().uuid(),
});

export default async function RunDetailPage({
  params,
}: {
  params: Promise<{ id: string; runId: string }>;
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

  let run;
  try {
    run = await getRun(parsed.data.runId);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  return (
    <div className="space-y-6 p-6">
      <Link
        href={`/projects/${project.id}/ci-cd/${run.workflowId}`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        Back to workflow
      </Link>

      <RunDetailPanel initialRun={run} />
    </div>
  );
}
