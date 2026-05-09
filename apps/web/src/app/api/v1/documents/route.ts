import {
  created,
  handler,
  ok,
  parseJson,
  parseQuery,
  requireSession,
} from "@/lib/api";
import {
  CreateDocumentSchema,
  ListDocumentsQuerySchema,
} from "@/lib/validations/document-schema";
import { createDocument, listDocuments } from "@/server/documents";

export const GET = handler(async (req) => {
  await requireSession(req);
  const q = parseQuery(req, ListDocumentsQuerySchema);
  const items = await listDocuments(q);
  return ok(items);
});

export const POST = handler(async (req) => {
  await requireSession(req);
  const input = await parseJson(req, CreateDocumentSchema);
  const document = await createDocument(input);
  return created(document);
});
