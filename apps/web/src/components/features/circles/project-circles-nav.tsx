"use client";

import {
  ChevronRight,
  CircleDashed,
  Loader2,
  MoreHorizontal,
  Plus,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import {
  ApiClientError,
  listIssueCirclesRequest,
} from "@/lib/api-client";
import type { IssueCircleDTO } from "@/lib/validations/issue-circle-schema";
import { cn } from "@/lib/utils";

import { CreateCircleDialog } from "./create-circle-dialog";

const SIDEBAR_LIMIT = 3;

export function ProjectCirclesNav({
  projectId,
  pathname,
  active,
}: {
  projectId: string;
  pathname: string;
  // Whether the user is currently somewhere under /projects/{id}/circles.
  // Drives default-expanded state and styling.
  active: boolean;
}) {
  const [expanded, setExpanded] = useState(active);
  const [circles, setCircles] = useState<IssueCircleDTO[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Keep sidebar in sync when a circle is renamed from anywhere on the page.
  useEffect(() => {
    function onCircleUpdated(e: Event) {
      const updated = (e as CustomEvent).detail as IssueCircleDTO;
      setCircles((prev) =>
        prev
          ? prev.map((c) => (c.id === updated.id ? updated : c))
          : prev,
      );
    }
    window.addEventListener("circle-updated", onCircleUpdated);
    return () => window.removeEventListener("circle-updated", onCircleUpdated);
  }, []);

  // Refetch the most recent circles whenever the menu opens. Limit to one
  // extra row over the visible cap so we know whether to render the
  // "See more" button without a separate count call.
  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    listIssueCirclesRequest(projectId, { limit: SIDEBAR_LIMIT + 1 })
      .then((items) => {
        if (cancelled) return;
        setCircles(items);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError || err instanceof Error
            ? err.message
            : "Failed to load circles",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [expanded, projectId]);

  const visibleCircles = (circles ?? []).slice(0, SIDEBAR_LIMIT);
  const hasMore = (circles?.length ?? 0) > SIDEBAR_LIMIT;
  const circlesIndex = `/projects/${projectId}/circles`;

  function isCircleActive(circleId: string) {
    return pathname.startsWith(`${circlesIndex}/${circleId}`);
  }

  function handleCreated(circle: IssueCircleDTO) {
    setCircles((prev) => {
      const next = prev ? [circle, ...prev] : [circle];
      return next.slice(0, SIDEBAR_LIMIT + 1);
    });
  }

  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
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
            expanded && "rotate-90",
          )}
        />
        <CircleDashed
          className={cn(
            "size-4 shrink-0",
            active
              ? "text-accent-foreground"
              : "text-muted-foreground group-hover:text-foreground",
          )}
        />
        <span className="flex-1 truncate text-left">Circles</span>
        <span
          className="ml-auto flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label="New circle"
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            setCreateOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              setCreateOpen(true);
            }
          }}
        >
          <Plus className="size-3" />
        </span>
      </button>
      {expanded ? (
        <div className="ml-3 mt-0.5 flex flex-col gap-0.5 border-l border-border/60 pl-2">
          {loading && circles === null ? (
            <div className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              Loading…
            </div>
          ) : error ? (
            <p className="px-2 py-1 text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : visibleCircles.length === 0 ? (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              No circles yet.
            </p>
          ) : (
            visibleCircles.map((circle) => (
              <Link
                key={circle.id}
                href={`${circlesIndex}/${circle.id}`}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
                  isCircleActive(circle.id)
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <CircleDashed className="size-3.5 shrink-0" />
                <span className="truncate">{circle.name}</span>
              </Link>
            ))
          )}
          {hasMore ? (
            <Link
              href={circlesIndex}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
            >
              <MoreHorizontal className="size-3.5" />
              See more
            </Link>
          ) : null}
        </div>
      ) : null}

      <CreateCircleDialog
        open={createOpen}
        projectId={projectId}
        onOpenChange={setCreateOpen}
        onCreated={(c) => {
          handleCreated(c);
          setExpanded(true);
        }}
      />
    </div>
  );
}
