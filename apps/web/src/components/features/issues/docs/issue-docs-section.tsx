"use client";

import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { ApiClientError, listDocumentsRequest } from "@/lib/api-client";
import type { DocumentDTO } from "@/lib/validations/document-schema";
import { subscribe } from "@/lib/ws/client";

import { DeleteIssueDocDialog } from "./delete-issue-doc-dialog";
import { DocRow } from "./doc-row";
import { IssueDocDialog } from "./issue-doc-dialog";

type Props = {
  issueId: string;
};

type DialogState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "view"; doc: DocumentDTO }
  | { mode: "edit"; doc: DocumentDTO };

type DocStreamEvent =
  | { type: "document.created"; document: DocumentDTO }
  | { type: "document.updated"; document: DocumentDTO }
  | { type: "document.deleted"; documentId: string };

function applyDocStreamEvent(
  docs: DocumentDTO[],
  event: DocStreamEvent,
): DocumentDTO[] {
  if (event.type === "document.created") {
    // The issue-docs stream is keyed by issue id and carries both human issue
    // docs and agent context docs. Ignore anything that isn't a human doc so
    // agent docs don't leak into this section.
    if (event.document.linkEntity !== "issue") return docs;
    if (docs.some((d) => d.id === event.document.id)) return docs;
    return [...docs, event.document];
  }
  if (event.type === "document.updated") {
    if (event.document.linkEntity !== "issue") return docs;
    return docs.map((d) => (d.id === event.document.id ? event.document : d));
  }
  // deleted — also drop descendants to mirror the DB parent/child cascade
  const removed = new Set<string>([event.documentId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const d of docs) {
      if (!removed.has(d.id) && d.parentId && removed.has(d.parentId)) {
        removed.add(d.id);
        changed = true;
      }
    }
  }
  return docs.filter((d) => !removed.has(d.id));
}

export function IssueDocsSection({ issueId }: Props) {
  const [docs, setDocs] = useState<DocumentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>({ mode: "closed" });
  const [deleteTarget, setDeleteTarget] = useState<DocumentDTO | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listDocumentsRequest({
        linkEntity: "issue",
        linkId: issueId,
      });
      setDocs(list);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load docs",
      );
    } finally {
      setLoading(false);
    }
  }, [issueId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount and when issueId changes
    void refresh();
  }, [refresh]);

  // Subscribe to server-pushed doc events so docs created/updated/deleted by
  // an agent (via MCP) or from another tab appear without a manual refresh.
  useEffect(() => {
    return subscribe("issue-docs", { issueId }, (payload) => {
      setDocs((prev) => applyDocStreamEvent(prev, payload as DocStreamEvent));
    });
  }, [issueId]);

  const handleSaved = useCallback(
    (doc: DocumentDTO, action: "created" | "updated") => {
      setDocs((prev) => {
        if (action === "created") return [...prev, doc];
        return prev.map((d) => (d.id === doc.id ? doc : d));
      });
      setDialog({ mode: "view", doc });
    },
    [],
  );

  const handleDeleted = useCallback((id: string) => {
    setDocs((prev) => prev.filter((d) => d.id !== id));
    setDeleteTarget(null);
  }, []);

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          Docs {!loading && docs.length > 0 ? `(${docs.length})` : null}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => setDialog({ mode: "create" })}
        >
          <Plus className="size-3.5" />
          Add doc
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading docs…</p>
      ) : docs.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No docs yet. Add one to capture context for this issue.
        </p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-md border border-border/60">
          {docs.map((doc) => (
            <li key={doc.id}>
              <DocRow
                doc={doc}
                onView={() => setDialog({ mode: "view", doc })}
                onEdit={() => setDialog({ mode: "edit", doc })}
                onDelete={() => setDeleteTarget(doc)}
              />
            </li>
          ))}
        </ul>
      )}

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <IssueDocDialog
        issueId={issueId}
        state={dialog}
        onClose={() => setDialog({ mode: "closed" })}
        onEdit={(doc) => setDialog({ mode: "edit", doc })}
        onView={(doc) => setDialog({ mode: "view", doc })}
        onSaved={handleSaved}
      />

      <DeleteIssueDocDialog
        doc={deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        onDeleted={handleDeleted}
      />
    </section>
  );
}
