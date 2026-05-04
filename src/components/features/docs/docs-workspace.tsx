"use client";

import { FileText } from "lucide-react";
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

  const selection = useMemo(
    () => (selectedId ? findPath(pages, selectedId) : null),
    [pages, selectedId],
  );

  return (
    <div className="flex h-[calc(100vh-3rem)] min-h-0 w-full">
      <DocsSidebar
        project={project}
        pages={pages}
        selectedId={selectedId}
        onSelect={setSelectedId}
      />

      {selection ? (
        <DocsPageView
          page={selection[selection.length - 1]}
          breadcrumb={selection}
        />
      ) : (
        <EmptyDocsState />
      )}
    </div>
  );
}

function EmptyDocsState() {
  return (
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
