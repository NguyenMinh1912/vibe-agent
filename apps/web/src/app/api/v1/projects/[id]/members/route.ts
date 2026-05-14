import {
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { AddProjectMemberSchema } from "@/lib/validations/project-member-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import {
  addProjectMember,
  listProjectMembers,
} from "@/server/projects/project-member.service";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "view");
  const members = await listProjectMembers(id);
  return ok(members);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "admin");
  const input = await parseJson(req, AddProjectMemberSchema);
  const member = await addProjectMember(id, input);
  return created(member);
});
