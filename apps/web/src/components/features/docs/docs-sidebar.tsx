"use client";

import {
  FolderKanban,
  LayoutGrid,
  Loader2,
  Plus,
  Search,
  X,
} from "lucide-react";
import Link from "next/link";

import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { DocsPageTree } from "./docs-page-tree";
import type { DocPage } from "./types";

type Props = {
  project: ProjectDTO;
  pages: DocPage[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  open: boolean;
  onClose: () => void;
  canCreate: boolean;
  creating: boolean;
  onCreatePage: () => void;
};

export function DocsSidebar({
  project,
  pages,
  selectedId,
  onSelect,
  open,
  onClose,
  canCreate,
  creating,
  onCreatePage,
}: Props) {
  return (
    <aside
      className={cn(
        "flex w-64 shrink-0 flex-col border-r border-border/60",
        // Mobile: fixed overlay with slide animation (top-0 since AppHeader is hidden on mobile docs)
        "fixed bottom-0 left-0 top-0 z-50 bg-background transition-transform duration-200 ease-in-out",
        open ? "translate-x-0" : "-translate-x-full",
        // Desktop: static sidebar, always visible
        "md:static md:top-auto md:bottom-auto md:z-auto md:translate-x-0 md:bg-muted/10 md:transition-none",
      )}
    >
      <div className="border-b border-border/60 px-2 py-2">
        <Link
          href="/projects"
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <LayoutGrid className="size-3.5" />
          <span>Projects</span>
        </Link>
      </div>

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
        <button
          type="button"
          onClick={onClose}
          className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
          aria-label="Close navigation"
        >
          <X className="size-3.5" />
        </button>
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
          onClick={onCreatePage}
          disabled={!canCreate || creating}
          className="flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          {creating ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Plus className="size-3.5" />
          )}
        </button>
      </div>

      <nav className="mt-1 flex-1 overflow-y-auto px-2 pb-3">
        {pages.length === 0 ? (
          canCreate ? (
            <button
              type="button"
              onClick={onCreatePage}
              disabled={creating}
              className="mx-2 mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-border/60 px-2 py-3 text-xs text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              {creating ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Plus className="size-3.5" />
              )}
              Create your first page
            </button>
          ) : (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">
              No pages yet.
            </p>
          )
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
