import {
  created,
  handler,
  ok,
  parseJson,
  requireSession,
} from "@/lib/api";
import { CreateApiKeySchema } from "@/lib/validations/api-key-schema";
import { createApiKey, listApiKeys } from "@/server/auth";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const items = await listApiKeys(session.user.id);
  return ok(items);
});

export const POST = handler(async (req) => {
  // Provisioning is intentionally cookie-only: a holder of one key should
  // not be able to mint additional keys for the same user.
  const session = await requireSession(req);
  const input = await parseJson(req, CreateApiKeySchema);
  const apiKey = await createApiKey(session.user.id, input.name);
  return created(apiKey);
});
