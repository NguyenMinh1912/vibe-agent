import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { openInVSCode } from "@/server/editor";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";
import { ensureIssueWorktree } from "@/server/sessions/worktree";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);

  // Each issue has a single worktree shared by all of its sessions. Make
  // sure it exists, then open it.
  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId);
  const pathToOpen = await ensureIssueWorktree({
    repoPath: project.repoPath,
    issueKey: issue.key,
  });

  // When the project has an SSH host configured (typical for VPS deploys),
  // the response carries a `vscode-remote://` URL the client opens so the
  // user's local VS Code drives the connection. Otherwise the server spawns
  // `code` directly and `url` is null.
  const result = await openInVSCode(pathToOpen, {
    sshHost: project.vscodeSshHost,
  });
  return ok(result);
});
