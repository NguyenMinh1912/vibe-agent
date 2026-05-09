"use client";

import { Loader2, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ApiClientError,
  deleteIssueViewRequest,
  listIssueViewsRequest,
} from "@/lib/api-client";
import type { IssueViewDTO } from "@/lib/validations/issue-view-schema";
import { cn } from "@/lib/utils";

import { IssueViewFormDialog } from "./issue-view-form-dialog";

// Sentinel id for the built-in "All issues" tab. Not a real row, so it
// can't be edited or deleted.
export const ALL_VIEW_ID = "__all__";

export type SelectedView = {
  id: string;
  jql: string;
};

type Props = {
  projectId: string;
  selectedId: string;
  onSelect: (view: SelectedView) => void;
  // Current value from the search input; pre-fills the "save view" dialog
  // so the user can persist what they're looking at without retyping it.
  currentJql: string;
};

export function IssueViewTabs({
  projectId,
  selectedId,
  onSelect,
  currentJql,
}: Props) {
  const [views, setViews] = useState<IssueViewDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingView, setEditingView] = useState<IssueViewDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<IssueViewDTO | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listIssueViewsRequest(projectId)
      .then((rows) => {
        if (cancelled) return;
        setViews(rows);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiClientError ? err.message : "Failed to load views",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  function openCreate() {
    setEditingView(null);
    setFormOpen(true);
  }

  function openEdit(view: IssueViewDTO) {
    setEditingView(view);
    setFormOpen(true);
  }

  function handleSaved(saved: IssueViewDTO) {
    setViews((prev) => {
      const idx = prev.findIndex((v) => v.id === saved.id);
      if (idx === -1) return [...prev, saved];
      const next = [...prev];
      next[idx] = saved;
      return next;
    });
    onSelect({ id: saved.id, jql: saved.jql });
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteIssueViewRequest(projectId, deleteTarget.id);
      setViews((prev) => prev.filter((v) => v.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) {
        onSelect({ id: ALL_VIEW_ID, jql: "" });
      }
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(
        err instanceof ApiClientError ? err.message : "Failed to delete view",
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      role="tablist"
      aria-label="Issue views"
      className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-2"
    >
      <ViewTab
        active={selectedId === ALL_VIEW_ID}
        label="All issues"
        onClick={() => onSelect({ id: ALL_VIEW_ID, jql: "" })}
      />
      {views.map((view) => (
        <ViewTab
          key={view.id}
          active={selectedId === view.id}
          label={view.name}
          onClick={() => onSelect({ id: view.id, jql: view.jql })}
          menu={
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`View ${view.name} options`}
                  onClick={(e) => e.stopPropagation()}
                  className="ml-0.5 inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <MoreHorizontal className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={() => openEdit(view)}>
                  <Pencil className="size-3.5" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => {
                    setDeleteError(null);
                    setDeleteTarget(view);
                  }}
                  className="text-destructive focus:text-destructive [&_svg]:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          }
        />
      ))}
      {loading ? (
        <Loader2 className="ml-1 size-3.5 animate-spin text-muted-foreground" />
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={openCreate}
        className="ml-auto h-7 gap-1 px-2 text-xs"
      >
        <Plus className="size-3.5" />
        New view
      </Button>

      {loadError ? (
        <p className="basis-full text-xs text-destructive" role="alert">
          {loadError}
        </p>
      ) : null}

      <IssueViewFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        projectId={projectId}
        view={editingView}
        defaultJql={editingView ? undefined : currentJql}
        onSaved={handleSaved}
      />

      <Dialog
        open={deleteTarget != null}
        onOpenChange={(next) => {
          if (deleting) return;
          if (!next) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this view?</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? `“${deleteTarget.name}” will be removed for everyone in this project. This cannot be undone.`
                : null}
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <p className="text-sm text-destructive" role="alert">
              {deleteError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDelete}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ViewTab({
  active,
  label,
  onClick,
  menu,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  menu?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "inline-flex h-7 items-center rounded-md px-1 text-xs font-medium transition-colors",
        active
          ? "bg-muted text-foreground"
          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={active}
        onClick={onClick}
        className="inline-flex h-full items-center px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
      >
        {label}
      </button>
      {menu}
    </div>
  );
}
