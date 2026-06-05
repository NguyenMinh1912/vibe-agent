import { handler, ok, parseParams, parseQuery, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { WorktreeTreeQuerySchema } from "@/lib/validations/editor-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import { isDocFile } from "@/server/docs";
import { getHostClientForUser, withHostClient } from "@/server/host";
import { getProjectById } from "@/server/projects";

/**
 * Read-only directory listing for the Local docs browser. Walks the
 * project's repo checkout (`repoPath`) and returns every folder plus only
 * the files that look like documentation, so the full repo file listing is
 * never shipped to the client.
 */
export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(auth.user.id, auth.user.role, id, "view");
  const { path: relPath } = parseQuery(req, WorktreeTreeQuerySchema);

  const project = await getProjectById(id, {
    userId: auth.user.id,
    userRole: auth.user.role,
  });
  const host = await getHostClientForUser(auth.user.id);
  const tree = await withHostClient(host, () =>
    host.listWorktreeTree({
      worktreePath: project.repoPath,
      relPath: relPath ?? "",
    }),
  );

  return ok({
    ...tree,
    entries: tree.entries.filter(
      (entry) => entry.kind === "directory" || isDocFile(entry.name),
    ),
  });
});
