import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { IssueEditorView } from "@/components/features/editor/issue-editor-view";
import { ErrorCode, isApiError } from "@/lib/api";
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

  let project;
  let issue;
  try {
    [project, issue] = await Promise.all([
      getProjectById(parsed.data.id),
      getIssueById(parsed.data.issueId),
    ]);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  if (issue.projectId !== parsed.data.id) notFound();

  return (
    <div className="flex h-[calc(100vh-3rem)] flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between border-b border-border/60 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <Link
            href={`/projects/${project.id}/issues/${issue.id}`}
            className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronLeft className="size-4" />
            {issue.key}
          </Link>
          <span className="truncate text-foreground">{issue.title}</span>
        </div>
        <div className="text-xs text-muted-foreground">
          Editing worktree on branch{" "}
          <span className="font-mono text-foreground">
            vibe/{issue.key}-editor
          </span>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <IssueEditorView issueId={issue.id} />
      </div>
    </div>
  );
}
