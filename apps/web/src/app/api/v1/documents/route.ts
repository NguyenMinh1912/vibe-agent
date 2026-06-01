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
  type DocumentLinkEntity,
  ListDocumentsQuerySchema,
} from "@/lib/validations/document-schema";
import {
  assertCanAccessDocument,
  assertCanAccessIssue,
  assertCanAccessProject,
  type AccessLevel,
} from "@/server/auth/access";
import { createDocument, listDocuments } from "@/server/documents";

async function assertCanAccessDocumentLink(
  userId: string,
  userRole: "admin" | "member",
  linkEntity: DocumentLinkEntity,
  linkId: string,
  level: AccessLevel,
) {
  if (linkEntity === "project") {
    await assertCanAccessProject(userId, userRole, linkId, level);
  } else if (linkEntity === "issue" || linkEntity === "agent_issue_docs") {
    // Agent context docs are issue-scoped (linkId = issue id).
    await assertCanAccessIssue(userId, userRole, linkId, level);
  } else {
    await assertCanAccessDocument(userId, userRole, linkId, level);
  }
}

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const q = parseQuery(req, ListDocumentsQuerySchema);
  await assertCanAccessDocumentLink(
    session.user.id,
    session.user.role,
    q.linkEntity,
    q.linkId,
    "view",
  );
  const items = await listDocuments(q);
  return ok(items);
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateDocumentSchema);
  await assertCanAccessDocumentLink(
    session.user.id,
    session.user.role,
    input.linkEntity,
    input.linkId,
    "edit",
  );
  const document = await createDocument(input);
  return created(document);
});
