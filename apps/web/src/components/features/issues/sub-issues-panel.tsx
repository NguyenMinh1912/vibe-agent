"use client";

import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { PriorityIcon, StatusIcon } from "@/components/ui";
import { ApiClientError, listIssuesRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { IssueDTO } from "@/lib/validations/issue-schema";

import { CreateIssueDrawer } from "./create-issue-drawer";
import { dbPriorityToIcon, dbStatusToIcon } from "./issue-display";
import { useIssueDrawer } from "./issue-drawer";

type Props = {
  // The issue whose sub-issues we render. We use the id for fetching and
  // the project id + key/title to lock the create form to this parent.
  parent: IssueDTO;
};

export function SubIssuesPanel({ parent }: Props) {
  const [children, setChildren] = useState<IssueDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const drawer = useIssueDrawer();

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // pageSize is generous — the panel renders inline and sub-issues are
      // typically a handful per parent. If counts grow large we'd add
      // pagination, but Linear shows the same flat list and it works fine.
      const page = await listIssuesRequest({
        projectId: parent.projectId,
        parentIssueId: parent.id,
        pageSize: 100,
      });
      setChildren(page.items);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load sub-issues",
      );
    } finally {
      setLoading(false);
    }
  }, [parent.id, parent.projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount and when the parent changes
    void refresh();
  }, [refresh]);

  function handleCreated(created: IssueDTO) {
    setChildren((prev) => [created, ...prev]);
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          Sub-issues
          {!loading && children.length > 0 ? ` (${children.length})` : null}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="size-3.5" />
          Add sub-issue
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : children.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No sub-issues yet. Break this down into smaller tasks if it helps.
        </p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-md border border-border/60">
          {children.map((child) => (
            <li key={child.id}>
              <ChildRow
                child={child}
                onOpen={() => drawer?.openIssue(child.id)}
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

      <CreateIssueDrawer
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectId={parent.projectId}
        parent={{ id: parent.id, key: parent.key, title: parent.title }}
        onCreated={handleCreated}
      />
    </section>
  );
}

function ChildRow({
  child,
  onOpen,
}: {
  child: IssueDTO;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm",
        "hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none",
      )}
    >
      <StatusIcon status={dbStatusToIcon(child.status)} />
      <span className="shrink-0 font-mono text-xs text-muted-foreground">
        {child.key}
      </span>
      <span className="min-w-0 flex-1 truncate">{child.title}</span>
      <PriorityIcon
        priority={dbPriorityToIcon(child.priority)}
        className="shrink-0 text-muted-foreground"
      />
    </button>
  );
}
