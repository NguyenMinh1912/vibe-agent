import { handler, ok, parseParams, parseQuery, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { WorktreeTreeQuerySchema } from "@/lib/validations/editor-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import { DOC_FILE_EXTENSIONS } from "@/server/docs";
import { getHostClientForUser, withHostClient } from "@/server/host";
import { getProjectById } from "@/server/projects";

/**
 * Read-only directory listing for the Local docs browser. Walks the
 * project's repo checkout (`repoPath`) and returns only the files that look
 * like documentation plus the folders that actually contain docs
 * (recursively), so empty folders and the full repo listing are never
 * shipped to the client.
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
    host.listWorktreeDocsTree({
      worktreePath: project.repoPath,
      relPath: relPath ?? "",
      docExtensions: DOC_FILE_EXTENSIONS,
    }),
  );

  return ok(tree);
});
