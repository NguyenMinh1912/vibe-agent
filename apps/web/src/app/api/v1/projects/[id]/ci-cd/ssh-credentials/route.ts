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
  CreateSshCredentialSchema,
} from "@/lib/validations/ci-cd-schema";
import { createSshCredential, listSshCredentials } from "@/server/ci-cd";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdProjectIdParamsSchema);
  const credentials = await listSshCredentials(id);
  return ok(credentials);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdProjectIdParamsSchema);
  const input = await parseJson(req, CreateSshCredentialSchema);
  const credential = await createSshCredential({
    projectId: id,
    name: input.name,
    host: input.host,
    port: input.port,
    user: input.user,
    authType: input.authType,
    secret: input.secret,
    createdBy: session.user.id,
  });
  return created(credential);
});
