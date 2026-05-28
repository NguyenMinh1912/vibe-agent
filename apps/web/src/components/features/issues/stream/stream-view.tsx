"use client";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { IssueCard } from "./issue-card";
import type { StreamColumns } from "./stream-columns-toggle";
import { StreamEmpty } from "./stream-empty";
import { useCardOpenState } from "./use-card-open-state";

type Props = {
  project: ProjectDTO;
  issues: IssueDTO[];
  total: number;
  columns: StreamColumns;
  filterActive: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMoreError?: string | null;
  onLoadMore?: () => void;
  onIssueUpdate?: (next: IssueDTO) => void;
};

// Tailwind class maps for the responsive column counts. Listed verbatim
// here (rather than computed) so the JIT compiler picks them up.
const COLUMN_CLASS: Record<StreamColumns, string> = {
  "1": "grid-cols-1",
  "2": "grid-cols-1 md:grid-cols-2",
  "3": "grid-cols-1 md:grid-cols-2 lg:grid-cols-3",
  "4": "grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
  auto: "grid-cols-[repeat(auto-fill,minmax(22rem,1fr))]",
};

const MULTI_COLUMN: Record<StreamColumns, boolean> = {
  "1": false,
  "2": true,
  "3": true,
  "4": true,
  auto: true,
};

export function StreamView({
  project,
  issues,
  total,
  columns,
  filterActive,
  hasMore = false,
  loadingMore = false,
  loadMoreError = null,
  onLoadMore,
  onIssueUpdate,
}: Props) {
  const { isOpen, toggle } = useCardOpenState(project.id, columns);

  if (issues.length === 0) {
    return <StreamEmpty filtered={filterActive} />;
  }

  const multiColumn = MULTI_COLUMN[columns];

  return (
    <>
      <div className={cn("grid gap-3", COLUMN_CLASS[columns])}>
        {issues.map((issue) => {
          const open = isOpen(issue.id);
          // In multi-column layouts an expanded card takes the full row so
          // the comments + composer aren't squeezed into one column's worth
          // of width (plan §3.3).
          return (
            <IssueCard
              key={issue.id}
              issue={issue}
              project={project}
              open={open}
              fullRow={open && multiColumn}
              onToggle={() => toggle(issue.id)}
              onIssueUpdate={onIssueUpdate}
            />
          );
        })}
      </div>
      {hasMore && onLoadMore ? (
        <div className="flex flex-col items-center gap-2 pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onLoadMore}
            disabled={loadingMore}
          >
            {loadingMore ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Loading…
              </>
            ) : (
              `Load more (${total - issues.length} remaining)`
            )}
          </Button>
          {loadMoreError ? (
            <p className="text-xs text-destructive" role="alert">
              {loadMoreError}
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
