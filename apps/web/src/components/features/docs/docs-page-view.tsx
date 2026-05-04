"use client";

import { ChevronRight, MessageSquare, MoreHorizontal, Share2, Star } from "lucide-react";

import { Button } from "@/components/ui/button";
import { RichTextEditor } from "@/components/ui/rich-text-editor";

import type { DocPage } from "./types";

type Props = {
  page: DocPage;
  breadcrumb: DocPage[];
};

export function DocsPageView({ page, breadcrumb }: Props) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-border/60 px-6 py-2">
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
                  <span className="mr-1">{crumb.emoji}</span>
                  {crumb.title}
                </span>
              </span>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="sm" className="gap-1.5">
            <Share2 className="size-3.5" />
            Share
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
            className="size-8 p-0"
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
        <article className="mx-auto w-full max-w-3xl px-12 pb-32 pt-16">
          <div className="mb-2 -ml-1 flex items-center gap-2 text-xs text-muted-foreground opacity-0 transition-opacity hover:opacity-100">
            <button type="button" className="rounded px-1.5 py-0.5 hover:bg-accent">
              Add icon
            </button>
            <button type="button" className="rounded px-1.5 py-0.5 hover:bg-accent">
              Add cover
            </button>
            <button type="button" className="rounded px-1.5 py-0.5 hover:bg-accent">
              Add comment
            </button>
          </div>

          <div className="mb-3 text-5xl leading-none">{page.emoji}</div>

          <h1 className="mb-6 text-4xl font-bold tracking-tight">
            {page.title}
          </h1>

          <RichTextEditor
            value={page.content}
            placeholder="Write something, or press '/' for commands…"
          />
        </article>
      </div>
    </div>
  );
}
