import "server-only";

import type { Document } from "@/lib/db/schema/documents";
import type { DocPageDTO } from "@/lib/validations/docs-schema";

import { listDocumentsByLink } from "./document.repository";

/**
 * Build the docs sidebar tree for a project from the `documents` table.
 *
 * The DocPageDTO shape is shared with the legacy filesystem-backed reader
 * so the docs UI doesn't need to branch on data source. `mdPath` is null
 * for DB-backed pages — saves go through the `/api/v1/documents/:id`
 * endpoint by document id rather than a worktree-relative path.
 */
export async function listProjectDocPages(
  projectId: string,
): Promise<DocPageDTO[]> {
  const rows = await listDocumentsByLink({
    linkEntity: "project",
    linkId: projectId,
  });
  return buildTree(rows);
}

function buildTree(rows: Document[]): DocPageDTO[] {
  const byParent = new Map<string | null, Document[]>();
  for (const row of rows) {
    const key = row.parentId;
    const list = byParent.get(key);
    if (list) list.push(row);
    else byParent.set(key, [row]);
  }

  function buildLevel(parentId: string | null): DocPageDTO[] {
    const list = byParent.get(parentId) ?? [];
    return list
      .slice()
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((row) => toDocPage(row, buildLevel(row.id)));
  }

  return buildLevel(null);
}

function toDocPage(row: Document, children: DocPageDTO[]): DocPageDTO {
  return {
    id: row.id,
    title: row.title,
    emoji: "",
    content: row.content ?? "",
    mdPath: null,
    children,
  };
}
