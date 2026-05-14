import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import {
  CicdSshCredentialIdParamsSchema,
  UpdateSshCredentialSchema,
} from "@/lib/validations/ci-cd-schema";
import { assertCanAccessSshCredential } from "@/server/auth/access";
import {
  deleteSshCredential,
  updateSshCredentialFields,
} from "@/server/ci-cd";

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(
    await ctx.params,
    CicdSshCredentialIdParamsSchema,
  );
  await assertCanAccessSshCredential(
    session.user.id,
    session.user.role,
    id,
    "edit",
  );
  const input = await parseJson(req, UpdateSshCredentialSchema);
  const credential = await updateSshCredentialFields({ id, ...input });
  return ok(credential);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(
    await ctx.params,
    CicdSshCredentialIdParamsSchema,
  );
  await assertCanAccessSshCredential(
    session.user.id,
    session.user.role,
    id,
    "edit",
  );
  await deleteSshCredential(id);
  return noContent();
});
