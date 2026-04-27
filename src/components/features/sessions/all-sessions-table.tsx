"use client";

import {
  Loader2,
  MoreHorizontal,
  Square,
  SquareCheck,
  SquareMinus,
  StopCircle,
  Terminal,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  deleteSessionRequest,
  stopSessionRequest,
} from "@/lib/api-client/sessions";
import { cn } from "@/lib/utils";
import type { SessionWithIssueDTO } from "@/lib/validations/session-schema";

import { statusBadgeVariant } from "./status";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

type Props = {
  initialSessions: SessionWithIssueDTO[];
};

export function AllSessionsTable({ initialSessions }: Props) {
  const router = useRouter();
  const [sessions, setSessions] = useState(initialSessions);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [isPending, startTransition] = useTransition();

  const allIds = sessions.map((s) => s.id);
  const allSelected = allIds.length > 0 && allIds.every((id) => selected.has(id));
  const someSelected = selected.size > 0 && !allSelected;

  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(allIds));
    }
  };

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const markBusy = (ids: string[]) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
  };

  const clearBusy = (ids: string[]) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  };

  const handleStop = useCallback(
    async (id: string) => {
      markBusy([id]);
      try {
        const updated = await stopSessionRequest(id);
        setSessions((prev) =>
          prev.map((s) => (s.id === id ? { ...s, ...updated } : s)),
        );
      } finally {
        clearBusy([id]);
      }
    },
    [],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      markBusy([id]);
      try {
        await deleteSessionRequest(id);
        setSessions((prev) => prev.filter((s) => s.id !== id));
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      } finally {
        clearBusy([id]);
      }
    },
    [],
  );

  const handleBulkStop = async () => {
    const ids = [...selected].filter((id) => {
      const s = sessions.find((x) => x.id === id);
      return s && (s.status === "running" || s.status === "pending");
    });
    if (ids.length === 0) return;
    markBusy(ids);
    try {
      const results = await Promise.allSettled(ids.map((id) => stopSessionRequest(id)));
      setSessions((prev) =>
        prev.map((s) => {
          const idx = ids.indexOf(s.id);
          if (idx === -1) return s;
          const result = results[idx];
          if (result?.status === "fulfilled") {
            return { ...s, ...result.value };
          }
          return s;
        }),
      );
    } finally {
      clearBusy(ids);
    }
  };

  const handleBulkDelete = async () => {
    const ids = [...selected];
    markBusy(ids);
    try {
      await Promise.allSettled(ids.map((id) => deleteSessionRequest(id)));
      setSessions((prev) => prev.filter((s) => !ids.includes(s.id)));
      setSelected(new Set());
    } finally {
      clearBusy(ids);
    }
  };

  const refresh = () => {
    startTransition(() => router.refresh());
  };

  if (sessions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
        <Terminal className="size-8 text-muted-foreground/40" />
        <p className="text-sm text-muted-foreground">No sessions yet.</p>
      </div>
    );
  }

  const stoppableCount = [...selected].filter((id) => {
    const s = sessions.find((x) => x.id === id);
    return s && (s.status === "running" || s.status === "pending");
  }).length;

  return (
    <div className="space-y-3">
      {selected.size > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-border/60 bg-muted/30 px-3 py-2">
          <span className="text-sm text-muted-foreground">
            {selected.size} selected
          </span>
          <div className="ml-auto flex items-center gap-2">
            {stoppableCount > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleBulkStop()}
                disabled={busyIds.size > 0}
              >
                <StopCircle className="size-3.5" />
                Stop {stoppableCount}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="text-destructive hover:text-destructive [&_svg]:text-destructive"
              onClick={() => void handleBulkDelete()}
              disabled={busyIds.size > 0}
            >
              <Trash2 className="size-3.5" />
              Delete {selected.size}
            </Button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-md border border-border/60">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border/60 bg-muted/30 text-left text-xs text-muted-foreground">
              <th className="w-10 px-3 py-2">
                <button
                  type="button"
                  onClick={toggleAll}
                  className="flex items-center text-muted-foreground hover:text-foreground"
                  aria-label="Toggle all"
                >
                  {allSelected ? (
                    <SquareCheck className="size-4" />
                  ) : someSelected ? (
                    <SquareMinus className="size-4" />
                  ) : (
                    <Square className="size-4" />
                  )}
                </button>
              </th>
              <th className="px-3 py-2 font-medium">Issue</th>
              <th className="hidden px-3 py-2 font-medium md:table-cell">Branch</th>
              <th className="hidden px-3 py-2 font-medium lg:table-cell">Worktree</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="hidden px-3 py-2 font-medium sm:table-cell">Created</th>
              <th className="w-10 px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {sessions.map((session) => {
              const isSelected = selected.has(session.id);
              const isBusy = busyIds.has(session.id);
              const canStop =
                session.status === "running" || session.status === "pending";

              return (
                <tr
                  key={session.id}
                  className={cn(
                    "group transition-colors hover:bg-muted/20",
                    isSelected && "bg-muted/30",
                  )}
                >
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => toggleOne(session.id)}
                      className="flex items-center text-muted-foreground hover:text-foreground"
                      aria-label="Select row"
                    >
                      {isSelected ? (
                        <SquareCheck className="size-4" />
                      ) : (
                        <Square className="size-4" />
                      )}
                    </button>
                  </td>

                  <td className="px-3 py-2">
                    <div className="space-y-0.5">
                      <Link
                        href={`/projects/${session.issueProjectId}/issues/${session.issueId}`}
                        className="line-clamp-1 font-medium hover:underline"
                      >
                        {session.issueTitle}
                      </Link>
                      <Badge variant="outline" className="text-[10px]">
                        {session.issueStatus.replace("_", " ")}
                      </Badge>
                    </div>
                  </td>

                  <td className="hidden px-3 py-2 md:table-cell">
                    {session.branchName ? (
                      <span className="font-mono text-xs text-muted-foreground">
                        {session.branchName}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground/40">—</span>
                    )}
                  </td>

                  <td className="hidden px-3 py-2 lg:table-cell">
                    {session.worktreePath ? (
                      <span
                        className="block max-w-[240px] truncate font-mono text-[10px] text-muted-foreground"
                        title={session.worktreePath}
                      >
                        {session.worktreePath}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground/40">—</span>
                    )}
                  </td>

                  <td className="px-3 py-2">
                    <Badge variant={statusBadgeVariant(session.status)}>
                      {session.status}
                    </Badge>
                  </td>

                  <td className="hidden px-3 py-2 text-xs text-muted-foreground sm:table-cell">
                    {dateFormat.format(new Date(session.createdAt))}
                  </td>

                  <td className="px-3 py-2">
                    {isBusy ? (
                      <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    ) : (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          aria-label="Session actions"
                          className={cn(
                            "flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors",
                            "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                          )}
                        >
                          <MoreHorizontal className="size-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {canStop && (
                            <DropdownMenuItem
                              onSelect={() => void handleStop(session.id)}
                            >
                              <StopCircle className="size-3.5" />
                              <span>Stop</span>
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            onSelect={() => void handleDelete(session.id)}
                            className="text-destructive focus:text-destructive [&_svg]:text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                            <span>Delete</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={refresh}
          disabled={isPending}
          className="text-xs text-muted-foreground"
        >
          {isPending ? (
            <Loader2 className="size-3 animate-spin" />
          ) : null}
          Refresh
        </Button>
      </div>
    </div>
  );
}
