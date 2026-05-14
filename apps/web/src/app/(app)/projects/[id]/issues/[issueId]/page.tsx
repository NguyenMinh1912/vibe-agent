import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { CreatePrButton } from "@/components/features/issues/create-pr-button";
import { GitDiffButton } from "@/components/features/issues/git-diff/git-diff-button";
import { IssueDetailView } from "@/components/features/issues/issue-detail-view";
import { OpenInTerminalButton } from "@/components/features/issues/open-in-terminal-button";
import { OpenInVSCodeButton } from "@/components/features/issues/open-in-vscode-button";
import { OpenOnlineEditorButton } from "@/components/features/issues/open-online-editor-button";
import { PreviewButton } from "@/components/features/issues/preview-button";
import { ErrorCode, isApiError } from "@/lib/api";
import { getCurrentUser } from "@/server/auth";
import { assertCanAccessProject } from "@/server/auth/access";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

const ParamsSchema = z.object({
  id: z.string().uuid(),
  issueId: z.string().uuid(),
});

export default async function IssueDetailPage({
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

  return (
    <div className="flex h-[calc(100vh-3rem)] flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <Link
            href={`/projects/${project.id}`}
            className="inline-flex min-w-0 items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronLeft className="size-4 shrink-0" />
            <span className="truncate">{project.name}</span>
          </Link>
          <span className="shrink-0 font-mono text-xs text-muted-foreground">
            {issue.key}
          </span>
        </div>
        <div className="-mr-1 flex items-center gap-1 overflow-x-auto pl-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <PreviewButton issueId={issue.id} project={project} />
          <GitDiffButton issueId={issue.id} />
          <CreatePrButton
            issueId={issue.id}
            projectId={project.id}
            defaultTitle={issue.title}
            defaultBody={issue.description ?? ""}
            existingPrUrl={issue.prUrl}
            prCreationStatus={issue.prCreationStatus}
            prCreationError={issue.prCreationError}
          />
          <OpenOnlineEditorButton projectId={project.id} issueId={issue.id} />
          <OpenInVSCodeButton issueId={issue.id} />
          <OpenInTerminalButton issueId={issue.id} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <IssueDetailView issue={issue} />
      </div>
    </div>
  );
}
