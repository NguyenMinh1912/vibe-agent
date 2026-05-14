import {
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import {
  CicdProjectIdParamsSchema,
  CreateWorkflowSchema,
} from "@/lib/validations/ci-cd-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import { createWorkflow, listWorkflows } from "@/server/ci-cd";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdProjectIdParamsSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "view");
  const workflows = await listWorkflows(id);
  return ok(workflows);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdProjectIdParamsSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "edit");
  const input = await parseJson(req, CreateWorkflowSchema);
  const workflow = await createWorkflow({
    projectId: id,
    spec: input.spec,
    createdBy: session.user.id,
  });
  return created(workflow);
});
