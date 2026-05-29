import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getHostClientForUser, withHostClient } from "@/server/host";
import { getProjectById } from "@/server/projects";

// Branches live on the host's filesystem, so listing them goes through the
// user's selected host client. Used by the worktree base-branch picker in
// project settings.
export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const project = await getProjectById(id, {
    userId: session.user.id,
    userRole: session.user.role,
  });
  const host = await getHostClientForUser(session.user.id);
  const result = await withHostClient(host, () =>
    host.listRepoBranches({ repoPath: project.repoPath }),
  );
  return ok(result);
});
