"use client";

import {
  ChevronRight,
  Menu,
  MessageSquare,
  MoreHorizontal,
  Share2,
  Star,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import { TiptapMarkdown } from "./tiptap-markdown";
import type { DocPage } from "./types";

type Props = {
  page: DocPage;
  breadcrumb: DocPage[];
  onMenuClick: () => void;
};

export function DocsPageView({ page, breadcrumb, onMenuClick }: Props) {
  const hasContent = page.content.trim().length > 0;
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onMenuClick}
            className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
            aria-label="Open navigation"
          >
            <Menu className="size-4" />
          </button>
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground"
          >
            {breadcrumb.map((crumb, index) => {
              const isLast = index === breadcrumb.length - 1;
              return (
                <span
                  key={crumb.id}
                  className="flex min-w-0 items-center gap-1"
                >
                  {index > 0 && (
                    <ChevronRight className="size-3.5 shrink-0 opacity-50" />
                  )}
                  <span
                    aria-current={isLast ? "page" : undefined}
                    className={
                      isLast ? "truncate text-foreground" : "truncate"
                    }
                  >
                    {crumb.emoji ? (
                      <span className="mr-1">{crumb.emoji}</span>
                    ) : null}
                    {crumb.title}
                  </span>
                </span>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="sm" className="hidden gap-1.5 sm:flex">
            <Share2 className="size-3.5" />
            Share
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Share"
            className="size-8 p-0 sm:hidden"
          >
            <Share2 className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Comments"
            className="size-8 p-0"
          >
            <MessageSquare className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Favorite"
            className="hidden size-8 p-0 sm:flex"
          >
            <Star className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="More"
            className="size-8 p-0"
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <article className="mx-auto w-full max-w-3xl px-4 pb-12 pt-8 sm:px-6">
          {page.emoji ? (
            <div className="mb-3 text-5xl leading-none">{page.emoji}</div>
          ) : null}

          <h1 className="mb-6 text-2xl font-bold tracking-tight sm:text-4xl">
            {page.title}
          </h1>

          {hasContent ? (
            <TiptapMarkdown content={page.content} />
          ) : (
            <p className="text-sm text-muted-foreground">
              This page has no content yet.
            </p>
          )}
        </article>
      </div>
    </div>
  );
}
