"use client";

import { CircleMinus, MoreHorizontal, Trash2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { KeyboardEvent, MouseEvent } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IssueTypeIcon,
  PriorityIcon,
  StatusIcon,
} from "@/components/ui";
import { formatDateShort } from "@/lib/date-format";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import { cn } from "@/lib/utils";

import { AgentDocCountBadge } from "./agent-doc-count-badge";
import { AgentStatusIndicator } from "./agent-status-indicator";
import { dbPriorityToIcon, dbStatusToIcon } from "./issue-display";
import { useIssueDrawer } from "./issue-drawer";
import {
  findIssueType,
  useProjectIssueTypes,
} from "./use-project-issue-types";

type Props = {
  issue: IssueDTO;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onRequestDelete: (issue: IssueDTO) => void;
  // Optional secondary action — surfaced via the dropdown above "Delete".
  // Used by circle pages so the user can detach an issue from a circle
  // without deleting it outright.
  secondaryAction?: {
    label: string;
    onSelect: (issue: IssueDTO) => void;
  };
};

export function IssueRow({
  issue,
  selected,
  onToggleSelect,
  onRequestDelete,
  secondaryAction,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const drawer = useIssueDrawer();
  const active = searchParams.get("issue") === issue.id;
  const issueTypes = useProjectIssueTypes(issue.projectId);
  const issueType = findIssueType(issueTypes, issue.typeId);

  function open() {
    // Prefer the drawer's imperative opener so a click reliably opens it
    // even when the URL already points at this issue (e.g. after the
    // user closed the drawer while the URL transition is still in
    // flight). Falls back to URL-only navigation when no drawer is
    // mounted in the tree.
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

  function stop(e: MouseEvent) {
    e.stopPropagation();
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={onKeyDown}
      className={cn(
        "group flex w-full items-center gap-2 border-b border-border/40 px-2 py-2 text-left text-sm transition-colors sm:gap-3 sm:px-3",
        "hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        "last:border-b-0 cursor-pointer",
        (active || selected) && "bg-muted/60",
      )}
    >
      <label
        onClick={stop}
        className={cn(
          "flex shrink-0 items-center justify-center",
          // On touch devices we can't rely on hover so keep the checkbox
          // visible. On larger screens hide until row hover, focus-within,
          // or selected — keeps the row clean.
          selected
            ? "opacity-100"
            : "sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100",
        )}
      >
        <input
          type="checkbox"
          aria-label={`Select issue ${issue.title}`}
          checked={selected}
          onChange={() => onToggleSelect(issue.id)}
          className="size-4 cursor-pointer rounded border-border accent-primary"
        />
      </label>
      <StatusIcon status={dbStatusToIcon(issue.status)} />
      {issueType ? (
        <IssueTypeIcon
          icon={issueType.icon}
          color={issueType.color}
          name={issueType.name}
          size={14}
        />
      ) : null}
      <span className="hidden shrink-0 font-mono text-xs text-muted-foreground sm:inline">
        {issue.key}
      </span>
      <span className="min-w-0 flex-1 truncate">
        {issue.parentIssueId ? (
          <span
            aria-hidden
            className="mr-1 text-muted-foreground/70"
            title="Sub-issue"
          >
            ↳
          </span>
        ) : null}
        {issue.title}
      </span>
      {issue.agent?.hasPendingQuestion ? (
        <span
          title="Agent is waiting for your answer"
          aria-label="Agent is waiting for your answer"
          className="flex shrink-0 items-center"
        >
          <span
            aria-hidden
            className="size-2 animate-pulse rounded-full bg-amber-500"
          />
        </span>
      ) : null}
      <AgentStatusIndicator
        agent={issue.agent}
        className="max-w-[6rem] sm:max-w-[16rem]"
      />
      <AgentDocCountBadge count={issue.agentDocCount} />
      <PriorityIcon
        priority={dbPriorityToIcon(issue.priority)}
        className="shrink-0 text-muted-foreground"
      />
      <span className="hidden w-12 shrink-0 text-right text-xs text-muted-foreground sm:inline">
        {formatDateShort(issue.updatedAt)}
      </span>
      <div onClick={stop} className="shrink-0">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Issue actions"
            className={cn(
              "flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors",
              "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              // Always visible on touch screens; reveal on hover/focus on larger screens.
              "sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 sm:data-[state=open]:opacity-100",
            )}
            onClick={stop}
          >
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {secondaryAction ? (
              <DropdownMenuItem
                onSelect={() => secondaryAction.onSelect(issue)}
              >
                <CircleMinus className="size-3.5" />
                <span>{secondaryAction.label}</span>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              onSelect={() => onRequestDelete(issue)}
              className="text-destructive focus:text-destructive [&_svg]:text-destructive"
            >
              <Trash2 className="size-3.5" />
              <span>Delete</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
