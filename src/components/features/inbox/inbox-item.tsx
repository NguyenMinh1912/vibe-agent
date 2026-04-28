"use client";

import { Bot } from "lucide-react";

import { PriorityIcon, StatusIcon } from "@/components/ui";
import {
  dbPriorityToIcon,
  dbStatusToIcon,
} from "@/components/features/issues/issue-display";
import { cn } from "@/lib/utils";
import type { InboxIssueDTO } from "@/lib/validations/issue-schema";

const TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});
const DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  const now = Date.now();
  const diff = now - then;
  const min = 60_000;
  const hour = 60 * min;
  const day = 24 * hour;
  if (diff < min) return "now";
  if (diff < hour) return `${Math.floor(diff / min)}m`;
  if (diff < day) return TIME_FORMAT.format(then);
  if (diff < 7 * day) return `${Math.floor(diff / day)}d`;
  return DATE_FORMAT.format(then);
}

function snippet(text: string, max = 90): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

type Props = {
  issue: InboxIssueDTO;
  active: boolean;
  onSelect: (id: string) => void;
};

export function InboxItem({ issue, active, onSelect }: Props) {
  const preview = issue.lastCommentPreview
    ? snippet(issue.lastCommentPreview)
    : issue.description
      ? snippet(issue.description.replace(/<[^>]+>/g, " "))
      : "No messages yet";

  const previewAuthor =
    issue.lastCommentActorType === "agent"
      ? issue.lastCommentAuthor ?? "Agent"
      : issue.lastCommentAuthor ?? null;

  return (
    <button
      type="button"
      onClick={() => onSelect(issue.id)}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex w-full items-start gap-3 border-b border-border/40 px-3 py-3 text-left transition-colors",
        "hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        active && "bg-muted/60",
      )}
    >
      <div className="flex flex-col items-center gap-1 pt-0.5">
        <StatusIcon status={dbStatusToIcon(issue.status)} />
        <PriorityIcon
          priority={dbPriorityToIcon(issue.priority)}
          className="text-muted-foreground"
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-sm font-medium">{issue.title}</span>
          <span className="shrink-0 text-[11px] text-muted-foreground">
            {formatRelative(issue.lastActivityAt)}
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-1 text-[11px] uppercase tracking-wide text-muted-foreground">
          <span className="truncate">{issue.projectName}</span>
          <span>·</span>
          <span className="font-mono normal-case">{issue.key}</span>
          {issue.commentCount > 0 ? (
            <>
              <span>·</span>
              <span>
                {issue.commentCount}{" "}
                {issue.commentCount === 1 ? "msg" : "msgs"}
              </span>
            </>
          ) : null}
        </div>
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
          {previewAuthor ? (
            <span className="inline-flex items-center gap-1 text-foreground/70">
              {issue.lastCommentActorType === "agent" ? (
                <Bot className="size-3" />
              ) : null}
              <span className="font-medium">{previewAuthor}:</span>{" "}
            </span>
          ) : null}
          <span>{preview}</span>
        </p>
      </div>
    </button>
  );
}
