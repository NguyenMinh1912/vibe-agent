"use client";

import Link from "next/link";
import {
  Bot,
  CheckCircle2,
  HelpCircle,
  MessageSquare,
  XCircle,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { NotificationDTO } from "@/lib/validations/notification-schema";

import { notificationHref } from "./notification-link";

type Props = {
  notification: NotificationDTO;
  onActivate: (n: NotificationDTO) => void;
};

const ICONS: Record<NotificationDTO["type"], LucideIcon> = {
  comment_created: MessageSquare,
  comment_mention: MessageSquare,
  session_succeeded: CheckCircle2,
  session_failed: XCircle,
  agent_question: HelpCircle,
};

export function NotificationItem({ notification, onActivate }: Props) {
  const href = notificationHref(notification);
  const Icon = ICONS[notification.type] ?? Bot;
  const unread = !notification.readAt;

  const title = formatTitle(notification);
  const subtitle = formatSubtitle(notification);
  const when = formatRelativeTime(notification.createdAt);

  const body = (
    <div
      className={cn(
        "group flex w-full items-start gap-3 rounded-md px-3 py-2 text-left transition-colors",
        unread ? "bg-accent/30 hover:bg-accent/50" : "hover:bg-muted",
      )}
    >
      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-3.5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate text-sm font-medium">{title}</p>
          <span className="shrink-0 text-[11px] text-muted-foreground">
            {when}
          </span>
        </div>
        {subtitle && (
          <p className="line-clamp-2 text-xs text-muted-foreground">
            {subtitle}
          </p>
        )}
      </div>
      {unread && (
        <span
          aria-hidden
          className="mt-2 size-2 shrink-0 rounded-full bg-primary"
        />
      )}
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        prefetch={false}
        onClick={() => onActivate(notification)}
        className="block"
      >
        {body}
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onActivate(notification)}
      className="block w-full"
    >
      {body}
    </button>
  );
}

function formatTitle(n: NotificationDTO): string {
  const issueRef = n.payload.issueKey
    ? `${n.payload.issueKey}`
    : n.payload.issueTitle ?? "an issue";
  switch (n.type) {
    case "comment_created":
      return `${n.actor.name} commented on ${issueRef}`;
    case "comment_mention":
      return `${n.actor.name} mentioned you on ${issueRef}`;
    case "session_succeeded":
      return `Agent run finished on ${issueRef}`;
    case "session_failed":
      return `Agent run failed on ${issueRef}`;
    case "agent_question":
      return `Agent is waiting on you on ${issueRef}`;
    default:
      return `Update on ${issueRef}`;
  }
}

function formatSubtitle(n: NotificationDTO): string | null {
  if (typeof n.payload.snippet === "string" && n.payload.snippet.length > 0) {
    return n.payload.snippet;
  }
  if (typeof n.payload.issueTitle === "string") return n.payload.issueTitle;
  return null;
}

function formatRelativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "now";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString();
}
