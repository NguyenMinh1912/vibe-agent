"use client";

import { ChevronRight, MessageSquare, MoreHorizontal, Share2, Star } from "lucide-react";
import type { ComponentPropsWithoutRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { DocPage } from "./types";

type Props = {
  page: DocPage;
  breadcrumb: DocPage[];
};

const markdownComponents: ComponentPropsWithoutRef<
  typeof ReactMarkdown
>["components"] = {
  h1: ({ className, ...props }) => (
    <h1
      {...props}
      className={cn(
        "mt-8 mb-4 text-3xl font-bold tracking-tight first:mt-0",
        className,
      )}
    />
  ),
  h2: ({ className, ...props }) => (
    <h2
      {...props}
      className={cn("mt-8 mb-3 text-2xl font-semibold tracking-tight", className)}
    />
  ),
  h3: ({ className, ...props }) => (
    <h3
      {...props}
      className={cn("mt-6 mb-2 text-xl font-semibold", className)}
    />
  ),
  p: ({ className, ...props }) => (
    <p {...props} className={cn("my-3 leading-7", className)} />
  ),
  a: ({ className, ...props }) => (
    <a
      {...props}
      target="_blank"
      rel="noreferrer noopener"
      className={cn(
        "text-primary underline underline-offset-2 hover:opacity-80",
        className,
      )}
    />
  ),
  ul: ({ className, ...props }) => (
    <ul {...props} className={cn("my-3 list-disc space-y-1 pl-6", className)} />
  ),
  ol: ({ className, ...props }) => (
    <ol
      {...props}
      className={cn("my-3 list-decimal space-y-1 pl-6", className)}
    />
  ),
  blockquote: ({ className, ...props }) => (
    <blockquote
      {...props}
      className={cn(
        "my-4 border-l-2 border-border pl-4 italic text-muted-foreground",
        className,
      )}
    />
  ),
  code: ({ className, ...props }) => (
    <code
      {...props}
      className={cn(
        "rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]",
        className,
      )}
    />
  ),
  pre: ({ className, ...props }) => (
    <pre
      {...props}
      className={cn(
        "my-4 overflow-x-auto rounded-md bg-muted p-4 text-sm leading-relaxed",
        className,
      )}
    />
  ),
  table: ({ className, ...props }) => (
    <div className="my-4 overflow-x-auto">
      <table
        {...props}
        className={cn("w-full border-collapse text-sm", className)}
      />
    </div>
  ),
  th: ({ className, ...props }) => (
    <th
      {...props}
      className={cn(
        "border border-border bg-muted px-3 py-2 text-left font-semibold",
        className,
      )}
    />
  ),
  td: ({ className, ...props }) => (
    <td
      {...props}
      className={cn("border border-border px-3 py-2", className)}
    />
  ),
};

export function DocsPageView({ page, breadcrumb }: Props) {
  const hasContent = page.content.trim().length > 0;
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
                  {crumb.emoji ? (
                    <span className="mr-1">{crumb.emoji}</span>
                  ) : null}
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
          {page.emoji ? (
            <div className="mb-3 text-5xl leading-none">{page.emoji}</div>
          ) : null}

          <h1 className="mb-6 text-4xl font-bold tracking-tight">
            {page.title}
          </h1>

          {hasContent ? (
            <div className="text-base text-foreground">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={markdownComponents}
              >
                {page.content}
              </ReactMarkdown>
            </div>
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
