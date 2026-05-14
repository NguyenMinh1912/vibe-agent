import { z } from "zod";

import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { UpdateProjectMemberSchema } from "@/lib/validations/project-member-schema";
import { assertCanAccessProject } from "@/server/auth/access";
import {
  changeProjectMemberRole,
  removeProjectMember,
} from "@/server/projects/project-member.service";

const MemberParamsSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
});

export const PATCH = handler<{ id: string; userId: string }>(
  async (req, ctx) => {
    const session = await requireSession(req);
    const { id, userId } = parseParams(await ctx.params, MemberParamsSchema);
    await assertCanAccessProject(
      session.user.id,
      session.user.role,
      id,
      "admin",
    );
    const { role } = await parseJson(req, UpdateProjectMemberSchema);
    await changeProjectMemberRole(id, userId, role);
    return ok({ userId, role });
  },
);

export const DELETE = handler<{ id: string; userId: string }>(
  async (req, ctx) => {
    const session = await requireSession(req);
    const { id, userId } = parseParams(await ctx.params, MemberParamsSchema);
    await assertCanAccessProject(
      session.user.id,
      session.user.role,
      id,
      "admin",
    );
    await removeProjectMember(id, userId);
    return noContent();
  },
);
