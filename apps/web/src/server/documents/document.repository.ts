import "server-only";

import { and, asc, count, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  documents,
  type Document,
  type NewDocument,
} from "@/lib/db/schema/documents";
import type {
  DocumentLinkEntity,
  ListDocumentsQuery,
} from "@/lib/validations/document-schema";

export async function findDocumentById(id: string): Promise<Document | null> {
  const [row] = await db
    .select()
    .from(documents)
    .where(eq(documents.id, id))
    .limit(1);
  return row ?? null;
}

export async function listDocumentsByLink({
  linkEntity,
  linkId,
  ownerAgentId,
}: ListDocumentsQuery): Promise<Document[]> {
  return db
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.linkEntity, linkEntity),
        eq(documents.linkId, linkId),
        ownerAgentId !== undefined
          ? sql`${documents.metadata} ->> 'ownerAgentId' = ${ownerAgentId}`
          : undefined,
      ),
    )
    .orderBy(asc(documents.createdAt));
}

// Per-issue count of agent context docs (linkEntity = 'agent_issue_docs',
// linkId = issue id). Batched for the issues list so the card badge needs no
// per-card fetch. Issues with no agent docs are simply absent from the map.
export async function countAgentDocsForIssues(
  issueIds: string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (issueIds.length === 0) return out;
  const rows = await db
    .select({ linkId: documents.linkId, value: count() })
    .from(documents)
    .where(
      and(
        eq(documents.linkEntity, "agent_issue_docs"),
        inArray(documents.linkId, issueIds),
      ),
    )
    .groupBy(documents.linkId);
  for (const r of rows) out.set(r.linkId, Number(r.value));
  return out;
}

export async function listDocumentsByParent(
  parentId: string,
): Promise<Document[]> {
  return db
    .select()
    .from(documents)
    .where(eq(documents.parentId, parentId))
    .orderBy(asc(documents.createdAt));
}

export async function insertDocument(data: NewDocument): Promise<Document> {
  const [row] = await db.insert(documents).values(data).returning();
  if (!row) throw new Error("Failed to insert document");
  return row;
}

export async function updateDocument(
  id: string,
  patch: Partial<NewDocument>,
): Promise<Document | null> {
  const [row] = await db
    .update(documents)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(documents.id, id))
    .returning();
  return row ?? null;
}

export async function deleteDocument(id: string): Promise<boolean> {
  const rows = await db
    .delete(documents)
    .where(eq(documents.id, id))
    .returning({ id: documents.id });
  return rows.length > 0;
}

// Helper used by the service when validating that a candidate `parentId`
// belongs to the same (linkEntity, linkId) the new/updated row sits under.
export async function findDocumentLink(
  id: string,
): Promise<{ linkEntity: DocumentLinkEntity; linkId: string } | null> {
  const [row] = await db
    .select({ linkEntity: documents.linkEntity, linkId: documents.linkId })
    .from(documents)
    .where(eq(documents.id, id))
    .limit(1);
  return row ?? null;
}
