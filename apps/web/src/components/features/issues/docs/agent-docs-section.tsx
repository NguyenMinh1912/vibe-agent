"use client";

import { Bot, Plus, User } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ApiClientError,
  listAgentsRequest,
  listDocumentsRequest,
} from "@/lib/api-client";
import type { AgentDTO } from "@/lib/validations/agent-schema";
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

const UNASSIGNED = "__unassigned__";

// The issue-docs stream is keyed by issue id and carries both human issue docs
// and agent context docs. This section only reacts to agent context docs.
function applyAgentDocStreamEvent(
  docs: DocumentDTO[],
  event: DocStreamEvent,
): DocumentDTO[] {
  if (event.type === "document.created") {
    if (event.document.linkEntity !== "agent_issue_docs") return docs;
    if (docs.some((d) => d.id === event.document.id)) return docs;
    return [...docs, event.document];
  }
  if (event.type === "document.updated") {
    if (event.document.linkEntity !== "agent_issue_docs") return docs;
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

type AgentGroup = {
  agentId: string | null;
  name: string;
  icon: string | null;
  docs: DocumentDTO[];
};

// Group docs by their owning agent (metadata.ownerAgentId). Human-created or
// unowned agent docs fall under an "Unassigned" group sorted last. Agent
// groups are sorted by name; docs within a group keep creation order.
function groupDocsByAgent(
  docs: DocumentDTO[],
  agents: Map<string, AgentDTO>,
): AgentGroup[] {
  const buckets = new Map<string, DocumentDTO[]>();
  for (const doc of docs) {
    const key = doc.metadata?.ownerAgentId ?? UNASSIGNED;
    const list = buckets.get(key);
    if (list) list.push(doc);
    else buckets.set(key, [doc]);
  }

  const groups: AgentGroup[] = [];
  for (const [key, groupDocs] of buckets) {
    if (key === UNASSIGNED) continue;
    const agent = agents.get(key);
    groups.push({
      agentId: key,
      name: agent?.name ?? "Unknown agent",
      icon: agent?.icon ?? null,
      docs: groupDocs,
    });
  }
  groups.sort((a, b) => a.name.localeCompare(b.name));

  const unassigned = buckets.get(UNASSIGNED);
  if (unassigned) {
    groups.push({
      agentId: null,
      name: "Unassigned",
      icon: null,
      docs: unassigned,
    });
  }
  return groups;
}

export function AgentDocsSection({ issueId }: Props) {
  const [docs, setDocs] = useState<DocumentDTO[]>([]);
  const [agents, setAgents] = useState<Map<string, AgentDTO>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>({ mode: "closed" });
  const [deleteTarget, setDeleteTarget] = useState<DocumentDTO | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listDocumentsRequest({
        linkEntity: "agent_issue_docs",
        linkId: issueId,
      });
      setDocs(list);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load agent docs",
      );
    } finally {
      setLoading(false);
    }
  }, [issueId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount and when issueId changes
    void refresh();
  }, [refresh]);

  // Resolve owning agents so each group can show its name + icon. Best-effort:
  // a failure just leaves docs grouped under "Unknown agent".
  useEffect(() => {
    let cancelled = false;
    void listAgentsRequest({ pageSize: 100 })
      .then((list) => {
        if (cancelled) return;
        setAgents(new Map(list.map((a) => [a.id, a])));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Server-pushed doc events so docs created/updated/deleted by an agent (via
  // MCP) or from another tab appear without a manual refresh.
  useEffect(() => {
    return subscribe("issue-docs", { issueId }, (payload) => {
      setDocs((prev) =>
        applyAgentDocStreamEvent(prev, payload as DocStreamEvent),
      );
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

  const groups = useMemo(
    () => groupDocsByAgent(docs, agents),
    [docs, agents],
  );

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          Agent docs {!loading && docs.length > 0 ? `(${docs.length})` : null}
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
        <p className="text-sm text-muted-foreground">Loading agent docs…</p>
      ) : docs.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No agent docs yet. Agents capture context here as they work.
        </p>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => (
            <div key={group.agentId ?? UNASSIGNED} className="space-y-1">
              <div className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground">
                {group.agentId === null ? (
                  <User className="size-3.5 shrink-0" aria-hidden="true" />
                ) : group.icon ? (
                  <span aria-hidden="true">{group.icon}</span>
                ) : (
                  <Bot className="size-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{group.name}</span>
              </div>
              <ul className="divide-y divide-border/60 rounded-md border border-border/60">
                {group.docs.map((doc) => (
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
            </div>
          ))}
        </div>
      )}

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <IssueDocDialog
        issueId={issueId}
        state={dialog}
        linkEntity="agent_issue_docs"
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
