import { ChevronLeft, GitBranch } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { IssueEditorView } from "@/components/features/editor/issue-editor-view";
import { ErrorCode, isApiError } from "@/lib/api";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

const ParamsSchema = z.object({
  id: z.string().uuid(),
  issueId: z.string().uuid(),
});

export default async function IssueEditorPage({
  params,
}: {
  params: Promise<{ id: string; issueId: string }>;
}) {
  const resolved = await params;
  const parsed = ParamsSchema.safeParse(resolved);
  if (!parsed.success) notFound();

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let project;
  let issue;
  try {
    await assertCanAccessProject(user.id, user.role, parsed.data.id, "view");
    [project, issue] = await Promise.all([
      getProjectById(parsed.data.id),
      getIssueById(parsed.data.issueId),
    ]);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  if (issue.projectId !== parsed.data.id) notFound();

  const branch = `vibe/${issue.key}-editor`;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border bg-muted px-3 text-xs text-foreground">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href={`/projects/${project.id}/issues/${issue.id}`}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            title="Back to issue"
          >
            <ChevronLeft className="size-3.5" />
            {issue.key}
          </Link>
          <span className="text-muted-foreground/60">/</span>
          <span className="truncate text-foreground">{issue.title}</span>
        </div>
        <div className="hidden items-center gap-1 text-muted-foreground sm:flex">
          <GitBranch className="size-3.5" />
          <span className="font-mono text-[11px]">{branch}</span>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <IssueEditorView issueId={issue.id} branch={branch} />
      </div>
    </div>
  );
}
