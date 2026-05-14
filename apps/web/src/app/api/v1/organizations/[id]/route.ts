import { z } from "zod";

import { handler, ok, parseJson, parseParams, requireSession } from "@/lib/api";
import { UpdateOrganizationSchema } from "@/lib/validations/organization-schema";
import { updateOrganization } from "@/server/organizations/service";

const ParamsSchema = z.object({ id: z.string().uuid() });

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, ParamsSchema);
  const input = await parseJson(req, UpdateOrganizationSchema);
  const org = await updateOrganization(id, input, { userId: session.user.id });
  return ok(org);
});
