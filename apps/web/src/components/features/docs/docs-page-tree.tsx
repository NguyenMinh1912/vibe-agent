"use client";

import { ChevronRight, FileText, MoreHorizontal, Plus } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import type { DocPage } from "./types";

type Props = {
  pages: DocPage[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

export function DocsPageTree({ pages, selectedId, onSelect }: Props) {
  return (
    <ul className="flex flex-col gap-px">
      {pages.map((page) => (
        <DocsPageTreeNode
          key={page.id}
          page={page}
          depth={0}
          selectedId={selectedId}
          onSelect={onSelect}
        />
      ))}
    </ul>
  );
}

function DocsPageTreeNode({
  page,
  depth,
  selectedId,
  onSelect,
}: {
  page: DocPage;
  depth: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const hasChildren = page.children.length > 0;
  const isSelected = selectedId === page.id;
  const containsSelected = containsPage(page, selectedId);
  const [expanded, setExpanded] = useState(containsSelected);

  const open = expanded || containsSelected;

  return (
    <li>
      <div
        className={cn(
          "group flex items-center gap-1 rounded-md pr-1 text-sm transition-colors",
          isSelected
            ? "bg-accent text-accent-foreground"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        )}
        style={{ paddingLeft: `${depth * 12 + 4}px` }}
      >
        <button
          type="button"
          aria-label={open ? "Collapse" : "Expand"}
          onClick={(e) => {
            e.stopPropagation();
            if (hasChildren) setExpanded((v) => !v);
          }}
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded transition-colors",
            hasChildren
              ? "text-muted-foreground hover:bg-accent hover:text-foreground"
              : "pointer-events-none opacity-0",
          )}
        >
          <ChevronRight
            className={cn(
              "size-3.5 transition-transform",
              open && "rotate-90",
            )}
          />
        </button>

        <button
          type="button"
          onClick={() => onSelect(page.id)}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
        >
          <PageIcon emoji={page.emoji} />
          <span className="truncate">{page.title}</span>
        </button>

        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            aria-label="Page actions"
            className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <MoreHorizontal className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Add sub-page"
            className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Plus className="size-3.5" />
          </button>
        </div>
      </div>

      {hasChildren && open && (
        <ul className="flex flex-col gap-px">
          {page.children.map((child) => (
            <DocsPageTreeNode
              key={child.id}
              page={child}
              depth={depth + 1}
              selectedId={selectedId}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function PageIcon({ emoji }: { emoji: string }) {
  if (emoji && emoji.trim().length > 0) {
    return (
      <span className="grid size-4 shrink-0 place-items-center text-[13px] leading-none">
        {emoji}
      </span>
    );
  }
  return <FileText className="size-4 shrink-0 opacity-70" />;
}

function containsPage(page: DocPage, id: string | null): boolean {
  if (!id) return false;
  if (page.id === id) return true;
  return page.children.some((child) => containsPage(child, id));
}
