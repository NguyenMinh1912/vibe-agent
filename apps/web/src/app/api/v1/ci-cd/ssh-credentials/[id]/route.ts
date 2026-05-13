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
import {
  deleteSshCredential,
  updateSshCredentialFields,
} from "@/server/ci-cd";

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(
    await ctx.params,
    CicdSshCredentialIdParamsSchema,
  );
  const input = await parseJson(req, UpdateSshCredentialSchema);
  const credential = await updateSshCredentialFields({ id, ...input });
  return ok(credential);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(
    await ctx.params,
    CicdSshCredentialIdParamsSchema,
  );
  await deleteSshCredential(id);
  return noContent();
});
