"use client";

import { LayoutGrid, List as ListIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import type { IssueDTO } from "@/lib/validations/issue-schema";
import { cn } from "@/lib/utils";

import { IssueKanban } from "./issue-kanban";
import { IssueList } from "./issue-list";
import { NewIssueButton } from "./new-issue-button";

type ViewMode = "list" | "kanban";

function parseView(value: string | null): ViewMode {
  return value === "kanban" ? "kanban" : "list";
}

export function IssuesSection({
  projectId,
  issues,
  total,
}: {
  projectId: string;
  issues: IssueDTO[];
  total: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const view = parseView(searchParams.get("view"));

  function setView(next: ViewMode) {
    if (next === view) return;
    const params = new URLSearchParams(searchParams.toString());
    if (next === "kanban") params.set("view", "kanban");
    else params.delete("view");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">
          {total} {total === 1 ? "issue" : "issues"}
        </h2>
        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Issue view mode"
            className="inline-flex h-8 items-center rounded-md bg-muted/40 p-1"
          >
            <ViewToggleButton
              active={view === "list"}
              onClick={() => setView("list")}
              label="List"
              icon={<ListIcon className="size-3.5" />}
            />
            <ViewToggleButton
              active={view === "kanban"}
              onClick={() => setView("kanban")}
              label="Kanban"
              icon={<LayoutGrid className="size-3.5" />}
            />
          </div>
          <NewIssueButton projectId={projectId} size="sm" />
        </div>
      </div>

      {view === "kanban" ? (
        <IssueKanban issues={issues} />
      ) : (
        <IssueList issues={issues} />
      )}
    </section>
  );
}

function ViewToggleButton({
  active,
  onClick,
  label,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-background text-foreground shadow-sm"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      {label}
    </button>
  );
}
