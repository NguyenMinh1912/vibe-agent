import { notFound } from "next/navigation";

import { DocsWorkspace } from "@/components/features/docs/docs-workspace";
import type { EditContext } from "@/components/features/docs/types";
import { ErrorCode, isApiError } from "@/lib/api";
import { ProjectKeyField } from "@/lib/validations/project-schema";
import { readProjectDocs } from "@/server/docs";
import { getHostClient } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectByKey } from "@/server/projects";

export default async function ProjectDocsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectKey: string }>;
  searchParams: Promise<{ editIssueId?: string | string[] }>;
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

  const search = await searchParams;
  const rawEditIssueId = Array.isArray(search.editIssueId)
    ? search.editIssueId[0]
    : search.editIssueId;
  const editIssueId =
    typeof rawEditIssueId === "string" && rawEditIssueId.trim().length > 0
      ? rawEditIssueId
      : null;

  let edit: EditContext | null = null;
  let docsRoot = project.repoPath;

  if (editIssueId) {
    try {
      const issue = await getIssueById(editIssueId);
      if (issue.projectId !== project.id) notFound();
      const worktreePath = await getHostClient().ensureIssueWorktree({
        repoPath: project.repoPath,
        issueKey: issue.key,
      });
      docsRoot = worktreePath;
      edit = {
        issueId: issue.id,
        issueKey: issue.key,
        issueTitle: issue.title,
      };
    } catch (err) {
      // If the requested issue is gone or the worktree can't be created,
      // fall through to read-only mode rather than 404 — the user picked
      // a stale URL but the docs page itself is still useful.
      if (!(isApiError(err) && err.code === ErrorCode.NOT_FOUND)) throw err;
    }
  }

  const pages = await readProjectDocs(docsRoot);

  return <DocsWorkspace project={project} pages={pages} edit={edit} />;
}
