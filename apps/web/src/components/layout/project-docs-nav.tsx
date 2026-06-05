"use client";

import { BookText, ChevronRight, Cloud, HardDrive } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Expandable "Docs" group in the project sidebar with two children:
 * Remote docs (database-backed docs page) and Local docs (read-only
 * filesystem browser). Mirrors the swap-in pattern used for Circles.
 */
export function ProjectDocsNav({
  projectKey,
  pathname,
  active,
}: {
  projectKey: string;
  pathname: string;
  // Whether the user is currently somewhere under /docs/{key}.
  active: boolean;
}) {
  const [expanded, setExpanded] = useState(active);

  const remoteHref = `/docs/${projectKey}`;
  const localHref = `/docs/${projectKey}/local`;
  const localActive = pathname === localHref || pathname.startsWith(`${localHref}/`);
  // Remote is the docs index — match it only when we're not on a deeper
  // child route (e.g. /local), since its href is a prefix of theirs.
  const remoteActive = active && !localActive;

  const isExpanded = expanded || active;

  return (
    <div>
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setExpanded((v) => !v)}
        className={cn(
          "group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
          active
            ? "bg-accent text-accent-foreground"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        )}
      >
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 transition-transform",
            isExpanded && "rotate-90",
          )}
        />
        <BookText
          className={cn(
            "size-4 shrink-0",
            active
              ? "text-accent-foreground"
              : "text-muted-foreground group-hover:text-foreground",
          )}
        />
        <span className="flex-1 truncate text-left">Docs</span>
      </button>
      {isExpanded ? (
        <div className="ml-3 mt-0.5 flex flex-col gap-0.5 border-l border-border/60 pl-2">
          <DocsChild href={remoteHref} label="Remote docs" icon={Cloud} active={remoteActive} />
          <DocsChild href={localHref} label="Local docs" icon={HardDrive} active={localActive} />
        </div>
      ) : null}
    </div>
  );
}

function DocsChild({
  href,
  label,
  icon: Icon,
  active,
}: {
  href: string;
  label: string;
  icon: typeof Cloud;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
        active
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
}
