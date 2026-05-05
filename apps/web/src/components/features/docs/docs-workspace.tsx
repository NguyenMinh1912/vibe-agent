"use client";

import { FileText, Menu } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { ApiClientError, saveIssueDocRequest } from "@/lib/api-client";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { DocsPageView } from "./docs-page-view";
import { DocsSidebar } from "./docs-sidebar";
import type { DocPage, EditContext } from "./types";

type Props = {
  project: ProjectDTO;
  pages: DocPage[];
  /** When set, the workspace is in worktree-edit mode for this issue. */
  edit: EditContext | null;
};

export function DocsWorkspace({ project, pages, edit }: Props) {
  const initialId = useMemo(() => firstPageId(pages), [pages]);
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Per-file drafts keyed by mdPath. Survives switching between pages so
  // a user can edit several files before saving them one at a time.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingPath, setSavingPath] = useState<string | null>(null);
  // Bumped on Discard to force the editor to remount with the saved
  // content. Saving doesn't bump this — the editor's current state
  // already matches what's now on disk.
  const [editorVersion, setEditorVersion] = useState(0);

  const selection = useMemo(
    () => (selectedId ? findPath(pages, selectedId) : null),
    [pages, selectedId],
  );

  const currentPage = selection ? selection[selection.length - 1] : null;
  const currentMdPath = currentPage?.mdPath ?? null;
  const currentDraft =
    currentMdPath !== null ? drafts[currentMdPath] ?? null : null;

  const handleSelect = useCallback((id: string) => {
    setSelectedId(id);
    setSidebarOpen(false);
  }, []);

  const handleDraftChange = useCallback(
    (markdown: string) => {
      if (!currentMdPath) return;
      setDrafts((prev) => ({ ...prev, [currentMdPath]: markdown }));
    },
    [currentMdPath],
  );

  const handleDiscard = useCallback(() => {
    if (!currentMdPath) return;
    setDrafts((prev) => {
      if (!(currentMdPath in prev)) return prev;
      const next = { ...prev };
      delete next[currentMdPath];
      return next;
    });
    setEditorVersion((v) => v + 1);
  }, [currentMdPath]);

  const handleSave = useCallback(async () => {
    if (!edit || !currentMdPath || currentDraft === null) return;
    setSavingPath(currentMdPath);
    try {
      await saveIssueDocRequest(edit.issueId, {
        mdPath: currentMdPath,
        content: currentDraft,
      });
      toast.success("Saved to worktree", {
        description: `${edit.issueKey} · ${currentMdPath}`,
      });
      // Drop the draft now that it matches what's on disk. The page list
      // shown in the sidebar still reflects the version that was loaded
      // when the page rendered — a soft refresh would re-fetch but we
      // avoid triggering it here so the user keeps their place.
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[currentMdPath];
        return next;
      });
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to save",
      );
    } finally {
      setSavingPath(null);
    }
  }, [edit, currentMdPath, currentDraft]);

  return (
    <div className="relative flex h-screen min-h-0 w-full overflow-hidden md:h-[calc(100vh-3rem)]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <DocsSidebar
        project={project}
        pages={pages}
        selectedId={selectedId}
        onSelect={handleSelect}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      {selection && currentPage ? (
        <DocsPageView
          project={project}
          page={currentPage}
          breadcrumb={selection}
          edit={edit}
          draft={currentDraft}
          dirty={currentDraft !== null}
          saving={savingPath === currentMdPath}
          editorVersion={editorVersion}
          onDraftChange={handleDraftChange}
          onSave={handleSave}
          onDiscard={handleDiscard}
          onMenuClick={() => setSidebarOpen(true)}
        />
      ) : (
        <EmptyDocsState onMenuClick={() => setSidebarOpen(true)} />
      )}
    </div>
  );
}

function EmptyDocsState({ onMenuClick }: { onMenuClick: () => void }) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex h-11 items-center border-b border-border/60 px-4 md:hidden">
        <button
          type="button"
          onClick={onMenuClick}
          className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label="Open navigation"
        >
          <Menu className="size-4" />
        </button>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-muted">
          <FileText className="size-5 text-muted-foreground" />
        </div>
        <div>
          <p className="text-sm font-medium">No page selected</p>
          <p className="text-xs text-muted-foreground">
            Pick a page on the left, or create a new one.
          </p>
        </div>
      </div>
    </div>
  );
}

function firstPageId(pages: DocPage[]): string | null {
  if (pages.length === 0) return null;
  return pages[0].id;
}

function findPath(pages: DocPage[], id: string): DocPage[] | null {
  for (const page of pages) {
    if (page.id === id) return [page];
    const child = findPath(page.children, id);
    if (child) return [page, ...child];
  }
  return null;
}
