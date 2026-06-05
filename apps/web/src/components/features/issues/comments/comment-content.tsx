"use client";

import { useEffect, useRef, useState } from "react";
import type { ComponentPropsWithoutRef } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";

import { cn } from "@/lib/utils";

// Agent mention tokens are stored as `[@Name](agent:<id>)` markdown links.
// react-markdown strips unknown URL schemes by default, so allow `agent:`
// through and render those links as a (non-navigating) mention chip.
const AGENT_HREF_RE = /^agent:/i;

function urlTransform(url: string): string {
  return AGENT_HREF_RE.test(url) ? url : defaultUrlTransform(url);
}

type Props = {
  content: string;
  className?: string;
};

const COMMENT_COLLAPSE_PX = 200;

const components: ComponentPropsWithoutRef<typeof ReactMarkdown>["components"] =
  {
    a: ({ className, href, children, ...props }) => {
      // Agent mention: render the `@Name` link text as a chip, not a link.
      if (typeof href === "string" && AGENT_HREF_RE.test(href)) {
        return (
          <span
            data-agent-mention=""
            data-agent-id={href.replace(AGENT_HREF_RE, "")}
            className="rte-agent-mention"
          >
            {children}
          </span>
        );
      }
      return (
        <a
          {...props}
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          className={cn(
            "text-primary underline underline-offset-2 hover:opacity-80",
            className,
          )}
        >
          {children}
        </a>
      );
    },
    p: ({ className, ...props }) => (
      <p {...props} className={cn("whitespace-pre-wrap break-words", className)} />
    ),
    code: ({ className, ...props }) => (
      <code
        {...props}
        className={cn(
          "rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]",
          className,
        )}
      />
    ),
    pre: ({ className, ...props }) => (
      <pre
        {...props}
        className={cn(
          "overflow-x-auto rounded bg-muted p-3 text-xs leading-relaxed",
          className,
        )}
      />
    ),
    ul: ({ className, ...props }) => (
      <ul {...props} className={cn("list-disc pl-5", className)} />
    ),
    ol: ({ className, ...props }) => (
      <ol {...props} className={cn("list-decimal pl-5", className)} />
    ),
    blockquote: ({ className, ...props }) => (
      <blockquote
        {...props}
        className={cn(
          "border-l-2 border-border pl-3 italic text-muted-foreground",
          className,
        )}
      />
    ),
  };

export function CommentContent({ content, className }: Props) {
  const [collapsed, setCollapsed] = useState(true);
  const [naturalHeight, setNaturalHeight] = useState(0);
  const measureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    setNaturalHeight(el.getBoundingClientRect().height);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setNaturalHeight(entry.contentRect.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [content]);

  const isOverflowing = naturalHeight > COMMENT_COLLAPSE_PX;
  const showCollapsed = collapsed && isOverflowing;

  return (
    <div className="space-y-1">
      <div className="relative">
        <div
          className={cn(
            "overflow-hidden",
            showCollapsed ? "max-h-[200px]" : "max-h-none",
          )}
        >
          <div ref={measureRef}>
            <div
              className={cn(
                "space-y-2 text-sm leading-relaxed [&_p]:m-0 [&_:where(h1,h2,h3,h4)]:font-semibold",
                className,
              )}
            >
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={components}
                urlTransform={urlTransform}
              >
                {content}
              </ReactMarkdown>
            </div>
          </div>
        </div>
        {showCollapsed ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-background to-transparent"
          />
        ) : null}
      </div>
      {isOverflowing ? (
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="rounded text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {collapsed ? "Show more" : "Show less"}
        </button>
      ) : null}
    </div>
  );
}
