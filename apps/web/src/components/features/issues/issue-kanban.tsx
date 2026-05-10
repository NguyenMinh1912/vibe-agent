"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  type DragEvent,
  type KeyboardEvent,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
} from "react";

import { PriorityIcon, StatusIcon } from "@/components/ui";
import { updateIssueRequest } from "@/lib/api-client/issues";
import { formatDateShort } from "@/lib/date-format";
import type { IssueDTO, IssueStatus } from "@/lib/validations/issue-schema";
import { cn } from "@/lib/utils";

import { AgentStatusIndicator } from "./agent-status-indicator";
import {
  STATUS_LABEL_DB,
  STATUS_OPTIONS,
  dbPriorityToIcon,
  dbStatusToIcon,
} from "./issue-display";
import { IssueCleanDialog, isEndStatus } from "./issue-clean-dialog";
import { useIssueDrawer } from "./issue-drawer";

const DRAG_MIME = "application/x-vibe-issue";

export function IssueKanban({ issues }: { issues: IssueDTO[] }) {
  const router = useRouter();

  // useOptimistic reflects in-flight status changes during drop and reverts
  // automatically once the underlying `issues` prop updates after refresh.
  const [optimisticIssues, applyOptimisticStatus] = useOptimistic(
    issues,
    (state, update: { id: string; status: IssueStatus }) =>
      state.map((i) =>
        i.id === update.id ? { ...i, status: update.status } : i,
      ),
  );

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<IssueStatus | null>(null);
  const [cleanupTarget, setCleanupTarget] = useState<{
    issueId: string;
    status: IssueStatus;
  } | null>(null);

  // Make the board fill the remaining viewport height. Columns inherit the
  // height (they're flex children) and their bodies scroll independently.
  const boardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const update = () => {
      const top = el.getBoundingClientRect().top;
      // Page padding switches between p-4 (mobile) and p-6 (sm+) — keep
      // these in sync with src/app/(app)/projects/[id]/page.tsx.
      const bottomPadding = window.innerWidth >= 640 ? 24 : 16;
      const minHeight = 320;
      const height = Math.max(window.innerHeight - top - bottomPadding, minHeight);
      el.style.height = `${height}px`;
    };
    update();
    const ro = new ResizeObserver(update);
    // Observe the body so additions/removals above the board (header,
    // toolbar, browser chrome reflows) recompute the height.
    ro.observe(document.body);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<IssueStatus, IssueDTO[]>(
      STATUS_OPTIONS.map((s) => [s, []]),
    );
    for (const issue of optimisticIssues) {
      map.get(issue.status)?.push(issue);
    }
    return map;
  }, [optimisticIssues]);

  const handleDrop = useCallback(
    (status: IssueStatus, issueId: string) => {
      setDropTarget(null);
      setDraggingId(null);
      const current = issues.find((i) => i.id === issueId);
      if (!current || current.status === status) return;

      startTransition(async () => {
        applyOptimisticStatus({ id: issueId, status });
        try {
          await updateIssueRequest(issueId, { status });
          router.refresh();
          if (isEndStatus(status)) {
            setCleanupTarget({ issueId, status });
          }
        } catch {
          // Optimistic value is discarded automatically when the transition
          // ends without a matching server update; nothing to revert.
        }
      });
    },
    [issues, applyOptimisticStatus, router],
  );

  if (issues.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border/60 bg-muted/20 p-8 text-center text-sm text-muted-foreground">
        No issues yet. Create the first one to get started.
      </div>
    );
  }

  return (
    <>
      <div ref={boardRef} className="flex gap-3 overflow-x-auto pb-2">
        {STATUS_OPTIONS.map((status) => (
          <KanbanColumn
            key={status}
            status={status}
            issues={grouped.get(status) ?? []}
            isDropTarget={dropTarget === status}
            draggingId={draggingId}
            onDragStartCard={setDraggingId}
            onDragEndCard={() => {
              setDraggingId(null);
              setDropTarget(null);
            }}
            onDragEnterColumn={() => setDropTarget(status)}
            onDragLeaveColumn={() =>
              setDropTarget((cur) => (cur === status ? null : cur))
            }
            onDropToColumn={(id) => {
              void handleDrop(status, id);
            }}
          />
        ))}
      </div>
      <IssueCleanDialog
        open={cleanupTarget !== null}
        onOpenChange={(next) => {
          if (!next) setCleanupTarget(null);
        }}
        issueId={cleanupTarget?.issueId ?? ""}
        status={cleanupTarget?.status ?? "done"}
        onCleaned={() => router.refresh()}
      />
    </>
  );
}

type ColumnProps = {
  status: IssueStatus;
  issues: IssueDTO[];
  isDropTarget: boolean;
  draggingId: string | null;
  onDragStartCard: (id: string) => void;
  onDragEndCard: () => void;
  onDragEnterColumn: () => void;
  onDragLeaveColumn: () => void;
  onDropToColumn: (id: string) => void;
};

function KanbanColumn({
  status,
  issues,
  isDropTarget,
  draggingId,
  onDragStartCard,
  onDragEndCard,
  onDragEnterColumn,
  onDragLeaveColumn,
  onDropToColumn,
}: ColumnProps) {
  function isIssueDrag(e: DragEvent<HTMLDivElement>) {
    // Some browsers don't expose custom types in dataTransfer.types during dragover.
    // We accept any drag while we have a tracked draggingId.
    return draggingId !== null || e.dataTransfer.types.includes(DRAG_MIME);
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    if (!isIssueDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (!isDropTarget) onDragEnterColumn();
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    // Only clear when leaving the column (not just entering a child).
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) return;
    onDragLeaveColumn();
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    if (!isIssueDrag(e)) return;
    e.preventDefault();
    const id =
      e.dataTransfer.getData(DRAG_MIME) ||
      e.dataTransfer.getData("text/plain") ||
      draggingId;
    if (id) onDropToColumn(id);
  }

  return (
    <div
      className={cn(
        "flex h-full w-72 shrink-0 flex-col rounded-lg border border-border/60 bg-muted/20 transition-colors",
        isDropTarget && "border-primary/60 bg-primary/5",
      )}
      onDragOver={handleDragOver}
      onDragEnter={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-border/40 px-3 py-2">
        <StatusIcon status={dbStatusToIcon(status)} />
        <span className="text-sm font-medium">{STATUS_LABEL_DB[status]}</span>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">
          {issues.length}
        </span>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
        {issues.length === 0 ? (
          <div
            className={cn(
              "flex min-h-20 items-center justify-center rounded-md border border-dashed border-border/40 px-2 text-center text-xs text-muted-foreground",
              isDropTarget && "border-primary/50 text-primary",
            )}
          >
            {isDropTarget ? "Drop here" : "No issues"}
          </div>
        ) : (
          issues.map((issue) => (
            <KanbanCard
              key={issue.id}
              issue={issue}
              dragging={draggingId === issue.id}
              onDragStart={onDragStartCard}
              onDragEnd={onDragEndCard}
            />
          ))
        )}
      </div>
    </div>
  );
}

function KanbanCard({
  issue,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  issue: IssueDTO;
  dragging: boolean;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const drawer = useIssueDrawer();
  const active = searchParams.get("issue") === issue.id;

  function open() {
    // See IssueRow for why we prefer the drawer's imperative opener.
    if (drawer) {
      drawer.openIssue(issue.id);
      return;
    }
    const params = new URLSearchParams(searchParams.toString());
    params.set("issue", issue.id);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open();
    }
  }

  function handleDragStart(e: DragEvent<HTMLDivElement>) {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(DRAG_MIME, issue.id);
    e.dataTransfer.setData("text/plain", issue.id);
    onDragStart(issue.id);
  }

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onDragStart={handleDragStart}
      onDragEnd={onDragEnd}
      onClick={open}
      onKeyDown={onKeyDown}
      aria-grabbed={dragging}
      className={cn(
        "group cursor-grab rounded-md border border-border/60 bg-background p-3 text-left text-sm shadow-sm transition-colors",
        "hover:border-border hover:bg-muted/40",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "active:cursor-grabbing",
        dragging && "opacity-40",
        active && "border-primary/60",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="line-clamp-2 flex-1 font-medium leading-snug">
          {issue.title}
        </span>
        <PriorityIcon
          priority={dbPriorityToIcon(issue.priority)}
          className="mt-0.5 shrink-0 text-muted-foreground"
        />
      </div>
      {issue.agent && (
        <AgentStatusIndicator
          agent={issue.agent}
          className="mt-2 max-w-full"
        />
      )}
      <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
        <span className="font-mono">{issue.key}</span>
        <span>{formatDateShort(issue.updatedAt)}</span>
      </div>
    </div>
  );
}
