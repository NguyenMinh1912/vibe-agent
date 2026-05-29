import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessIssue } from "@/server/auth/access";
import { getHostClientForUser } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, issueId, "edit");

  // Each issue has a single worktree shared by all of its sessions. Make
  // sure it exists, then open it.
  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId, {
    userId: session.user.id,
    userRole: session.user.role,
  });
  const host = await getHostClientForUser(session.user.id);
  const pathToOpen = await host.ensureIssueWorktree({
    repoPath: project.repoPath,
    issueKey: issue.key,
    baseBranch: project.worktreeBaseBranch ?? undefined,
  });

  // When the project has an SSH host configured (typical for VPS deploys),
  // the response carries a `vscode-remote://` URL the client opens so the
  // user's local VS Code drives the connection. Otherwise the server spawns
  // `code` directly and `url` is null.
  const result = await host.openInVSCode(pathToOpen, {
    sshHost: project.vscodeSshHost,
  });
  return ok(result);
});
