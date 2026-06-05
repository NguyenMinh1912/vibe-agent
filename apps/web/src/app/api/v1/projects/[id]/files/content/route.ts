import {
  ApiError,
  handler,
  ok,
  parseParams,
  parseQuery,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { WorktreeFileQuerySchema } from "@/lib/validations/editor-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import { isDocFile } from "@/server/docs";
import { getHostClientForUser, withHostClient } from "@/server/host";
import { getProjectById } from "@/server/projects";

/**
 * Read-only file contents for the Local docs browser. Restricted to
 * documentation files under the project's repo checkout.
 */
export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(auth.user.id, auth.user.role, id, "view");
  const { path: relPath } = parseQuery(req, WorktreeFileQuerySchema);
  if (!isDocFile(relPath)) {
    throw ApiError.badRequest("Not a documentation file");
  }

  const project = await getProjectById(id, {
    userId: auth.user.id,
    userRole: auth.user.role,
  });
  const host = await getHostClientForUser(auth.user.id);
  const file = await withHostClient(host, () =>
    host.readWorktreeFile({
      worktreePath: project.repoPath,
      relPath,
    }),
  );

  return ok(file);
});
