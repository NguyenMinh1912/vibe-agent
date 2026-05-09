"use client";

import { FileText, Menu } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  ApiClientError,
  createDocumentRequest,
  saveIssueDocRequest,
  updateDocumentRequest,
} from "@/lib/api-client";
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
  const router = useRouter();
  const initialId = useMemo(() => firstPageId(pages), [pages]);
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Per-page drafts keyed by page id (document UUID in DB mode, file path
  // in worktree mode — both are stable per page). Survives switching so a
  // user can edit several pages before saving them one at a time.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Bumped on Discard to force the editor to remount with the saved
  // content. Saving doesn't bump this — the editor's current state
  // already matches what's now on disk.
  const [editorVersion, setEditorVersion] = useState(0);

  const selection = useMemo(
    () => (selectedId ? findPath(pages, selectedId) : null),
    [pages, selectedId],
  );

  const currentPage = selection ? selection[selection.length - 1] : null;
  const currentDraft =
    currentPage !== null ? drafts[currentPage.id] ?? null : null;

  const handleSelect = useCallback((id: string) => {
    setSelectedId(id);
    setSidebarOpen(false);
  }, []);

  const handleDraftChange = useCallback(
    (markdown: string) => {
      if (!currentPage) return;
      setDrafts((prev) => ({ ...prev, [currentPage.id]: markdown }));
    },
    [currentPage],
  );

  const handleDiscard = useCallback(() => {
    if (!currentPage) return;
    setDrafts((prev) => {
      if (!(currentPage.id in prev)) return prev;
      const next = { ...prev };
      delete next[currentPage.id];
      return next;
    });
    setEditorVersion((v) => v + 1);
  }, [currentPage]);

  const handleSave = useCallback(async () => {
    if (!currentPage || currentDraft === null) return;
    setSavingId(currentPage.id);
    try {
      if (edit && currentPage.mdPath !== null) {
        // Worktree-edit mode: write back to the issue's checkout so
        // agents and the editor see the same files on disk.
        await saveIssueDocRequest(edit.issueId, {
          mdPath: currentPage.mdPath,
          content: currentDraft,
        });
        toast.success("Saved to worktree", {
          description: `${edit.issueKey} · ${currentPage.mdPath}`,
        });
      } else if (!edit) {
        await updateDocumentRequest(currentPage.id, {
          content: currentDraft,
        });
        toast.success("Saved");
        // Pull the freshly-saved content back into the SSR-rendered
        // page tree so a subsequent navigation doesn't show stale text.
        router.refresh();
      } else {
        return;
      }
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[currentPage.id];
        return next;
      });
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to save",
      );
    } finally {
      setSavingId(null);
    }
  }, [edit, currentPage, currentDraft, router]);

  const handleTitleSave = useCallback(
    async (title: string) => {
      if (!currentPage || edit) return;
      try {
        await updateDocumentRequest(currentPage.id, { title });
        router.refresh();
      } catch (err) {
        toast.error(
          err instanceof ApiClientError ? err.message : "Failed to update title",
        );
      }
    },
    [currentPage, edit, router],
  );

  const handleCreatePage = useCallback(async () => {
    // Worktree mode still goes through the file-based save flow — there's
    // no DB row to attach a new page to.
    if (edit) return;
    setCreating(true);
    try {
      const created = await createDocumentRequest({
        linkEntity: "project",
        linkId: project.id,
        title: "Untitled",
      });
      toast.success("Page created");
      router.refresh();
      setSelectedId(created.id);
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to create page",
      );
    } finally {
      setCreating(false);
    }
  }, [edit, project.id, router]);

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
        canCreate={!edit}
        creating={creating}
        onCreatePage={handleCreatePage}
      />

      {selection && currentPage ? (
        <DocsPageView
          project={project}
          page={currentPage}
          breadcrumb={selection}
          edit={edit}
          draft={currentDraft}
          dirty={currentDraft !== null}
          saving={savingId === currentPage.id}
          editorVersion={editorVersion}
          onDraftChange={handleDraftChange}
          onSave={handleSave}
          onDiscard={handleDiscard}
          onMenuClick={() => setSidebarOpen(true)}
          onTitleSave={handleTitleSave}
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
