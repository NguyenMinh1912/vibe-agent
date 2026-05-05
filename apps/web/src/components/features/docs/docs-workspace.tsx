"use client";

import { FileText, Menu } from "lucide-react";
import { useMemo, useState } from "react";

import type { ProjectDTO } from "@/lib/validations/project-schema";

import { DocsPageView } from "./docs-page-view";
import { DocsSidebar } from "./docs-sidebar";
import type { DocPage } from "./types";

type Props = {
  project: ProjectDTO;
  pages: DocPage[];
};

export function DocsWorkspace({ project, pages }: Props) {
  const initialId = useMemo(() => firstPageId(pages), [pages]);
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const selection = useMemo(
    () => (selectedId ? findPath(pages, selectedId) : null),
    [pages, selectedId],
  );

  function handleSelect(id: string) {
    setSelectedId(id);
    setSidebarOpen(false);
  }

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

      {selection ? (
        <DocsPageView
          page={selection[selection.length - 1]}
          breadcrumb={selection}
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
