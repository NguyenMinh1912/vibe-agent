import {
  created,
  handler,
  ok,
  parseJson,
  parseQuery,
  requireSession,
} from "@/lib/api";
import {
  CreateProjectSchema,
  ListProjectsQuerySchema,
} from "@/lib/validations/project-schema";
import { getAccessibleProjectIds } from "@/server/auth/access";
import { createProject, listProjects } from "@/server/projects";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const q = parseQuery(req, ListProjectsQuerySchema);
  const scope = await getAccessibleProjectIds(
    session.user.id,
    session.user.role,
  );
  const { items, total, page, pageSize } = await listProjects(q, scope);
  return ok(items, { meta: { page, pageSize, total } });
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateProjectSchema);
  const project = await createProject(input, { userId: session.user.id });
  return created(project);
});
