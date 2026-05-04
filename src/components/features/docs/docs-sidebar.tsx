"use client";

import { FolderKanban, Plus, Search } from "lucide-react";

import { Kbd } from "@/components/ui/kbd";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { DocsPageTree } from "./docs-page-tree";
import type { DocPage } from "./types";

type Props = {
  project: ProjectDTO;
  pages: DocPage[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

export function DocsSidebar({ project, pages, selectedId, onSelect }: Props) {
  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-border/60 bg-muted/10">
      <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2.5">
        <div className="flex size-7 items-center justify-center rounded-md bg-accent/60 text-accent-foreground">
          <FolderKanban className="size-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{project.name}</div>
          <div className="truncate text-[11px] uppercase tracking-wide text-muted-foreground">
            Docs
          </div>
        </div>
      </div>

      <div className="px-2 pt-2">
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-md border border-border/60 bg-background/60 px-2 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Search className="size-3.5" />
          <span className="flex-1">Search docs…</span>
          <Kbd>⌘K</Kbd>
        </button>
      </div>

      <div className="mt-4 flex items-center justify-between px-3">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Pages
        </span>
        <button
          type="button"
          aria-label="New page"
          className="flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Plus className="size-3.5" />
        </button>
      </div>

      <nav className="mt-1 flex-1 overflow-y-auto px-2 pb-3">
        {pages.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            No pages yet. Click + to create one.
          </p>
        ) : (
          <DocsPageTree
            pages={pages}
            selectedId={selectedId}
            onSelect={onSelect}
          />
        )}
      </nav>
    </aside>
  );
}
