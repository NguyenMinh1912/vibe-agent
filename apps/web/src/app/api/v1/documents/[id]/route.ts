import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { UpdateDocumentSchema } from "@/lib/validations/document-schema";
import { assertCanAccessDocument } from "@/server/auth/access";
import {
  deleteDocument,
  getDocumentById,
  updateDocument,
} from "@/server/documents";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessDocument(session.user.id, session.user.role, id, "view");
  const document = await getDocumentById(id);
  return ok(document);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessDocument(session.user.id, session.user.role, id, "edit");
  const patch = await parseJson(req, UpdateDocumentSchema);
  const document = await updateDocument(id, patch);
  return ok(document);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessDocument(session.user.id, session.user.role, id, "edit");
  await deleteDocument(id);
  return noContent();
});
