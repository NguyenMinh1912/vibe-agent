"use client";

import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  CornerDownRight,
  Loader2,
  MoreHorizontal,
  OctagonX,
  Pencil,
  Reply,
  Trash2,
  XCircle,
} from "lucide-react";
import { useState } from "react";

import { CommentContent } from "@/components/features/issues/comments/comment-content";
import { CommentForm } from "@/components/features/issues/comments/comment-form";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatTime } from "@/lib/date-format";
import { cn } from "@/lib/utils";
import type { CommentDTO } from "@/lib/validations/comment-schema";
import type { AgentRunStatus } from "@/lib/validations/session-schema";

const STATUS_BADGE: Record<
  AgentRunStatus,
  {
    label: string;
    variant: NonNullable<BadgeProps["variant"]>;
    Icon: typeof CheckCircle2;
    iconClass?: string;
  }
> = {
  idle: { label: "Idle", variant: "muted", Icon: CheckCircle2 },
  running: {
    label: "Running",
    variant: "info",
    Icon: Loader2,
    iconClass: "animate-spin",
  },
  succeeded: { label: "Done", variant: "success", Icon: CheckCircle2 },
  failed: { label: "Failed", variant: "destructive", Icon: XCircle },
  cancelled: { label: "Cancelled", variant: "muted", Icon: OctagonX },
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}

function snippet(text: string, max = 80): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

type Props = {
  comment: CommentDTO;
  parent?: CommentDTO;
  currentUserId: string;
  isAdmin: boolean;
  replying: boolean;
  busy: boolean;
  onStartReply: () => void;
  onCancelReply: () => void;
  onSubmitReply: (content: string) => Promise<boolean>;
  onEdit: (content: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  onOpenSession?: (sessionId: string) => void;
};

export function ChatMessage({
  comment,
  parent,
  currentUserId,
  isAdmin,
  replying,
  busy,
  onStartReply,
  onCancelReply,
  onSubmitReply,
  onEdit,
  onDelete,
  onOpenSession,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const isAgent = comment.actorType === "agent";
  const isOwn = !isAgent && comment.author.id === currentUserId;
  const canEdit = isOwn;
  const canDelete = isOwn || isAdmin;
  const edited = comment.updatedAt !== comment.createdAt;
  const statusMeta =
    isAgent && comment.sessionStatus ? STATUS_BADGE[comment.sessionStatus] : null;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(comment.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard may be unavailable in non-secure contexts; ignore
    }
  }

  const sessionId = comment.sessionId;
  const statusClickable = Boolean(statusMeta && sessionId && onOpenSession);

  const meta = (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-1 text-[11px] text-muted-foreground",
        isOwn ? "justify-end" : "justify-start",
      )}
    >
      <span className="font-medium text-foreground/80">
        {comment.author.name}
      </span>
      {isAgent ? (
        <Badge variant="secondary" className="h-4 px-1 text-[10px]">
          Agent
        </Badge>
      ) : null}
      {statusMeta ? (
        statusClickable && sessionId ? (
          <button
            type="button"
            onClick={() => onOpenSession?.(sessionId)}
            className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            title="Open agent session"
            aria-label="Open agent session"
          >
            <Badge
              variant={statusMeta.variant}
              className="h-4 cursor-pointer px-1 text-[10px] transition-opacity hover:opacity-80"
            >
              <statusMeta.Icon className={statusMeta.iconClass} />
              {statusMeta.label}
            </Badge>
          </button>
        ) : (
          <Badge
            variant={statusMeta.variant}
            className="h-4 px-1 text-[10px]"
          >
            <statusMeta.Icon className={statusMeta.iconClass} />
            {statusMeta.label}
          </Badge>
        )
      ) : null}
      <span>{formatTime(comment.createdAt)}</span>
      {edited ? <span>· edited</span> : null}
    </div>
  );

  const actions = (
    <div
      className={cn(
        "flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100",
        isOwn ? "flex-row-reverse" : "flex-row",
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={handleCopy}
        className="size-6 text-muted-foreground"
        aria-label={copied ? "Copied" : "Copy message"}
        title={copied ? "Copied!" : "Copy message"}
      >
        {copied ? (
          <Check className="size-3" />
        ) : (
          <Copy className="size-3" />
        )}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onStartReply}
        disabled={replying}
        className="size-6 text-muted-foreground"
        aria-label="Reply"
        title="Reply"
      >
        <Reply className="size-3" />
      </Button>
      {canEdit || canDelete ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-6 text-muted-foreground"
              aria-label="Message actions"
            >
              <MoreHorizontal className="size-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align={isOwn ? "end" : "start"}>
            {canEdit ? (
              <DropdownMenuItem
                onSelect={() => setEditing(true)}
                className="gap-2"
              >
                <Pencil className="size-3.5" />
                Edit
              </DropdownMenuItem>
            ) : null}
            {canDelete ? (
              <DropdownMenuItem
                onSelect={() => void onDelete()}
                className="gap-2 text-destructive focus:text-destructive"
              >
                <Trash2 className="size-3.5" />
                Delete
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );

  const bubble = (
    <div
      className={cn(
        "min-w-0 max-w-full rounded-2xl px-3.5 py-2.5 text-sm shadow-sm",
        isOwn
          ? "rounded-br-md bg-primary text-primary-foreground"
          : "rounded-bl-md border border-border/60 bg-muted/40 text-foreground",
      )}
    >
      {parent ? (
        <div
          className={cn(
            "mb-1.5 flex items-center gap-1 border-l-2 pl-2 text-[11px]",
            isOwn
              ? "border-primary-foreground/40 text-primary-foreground/80"
              : "border-border text-muted-foreground",
          )}
        >
          <CornerDownRight className="size-3 shrink-0" />
          <span className="truncate">
            <span className="font-medium">{parent.author.name}</span>
            <span> · </span>
            <span className="opacity-80">“{snippet(parent.content)}”</span>
          </span>
        </div>
      ) : null}
      {editing ? (
        <CommentForm
          initialValue={comment.content}
          submitLabel="Save"
          autoFocus
          onSubmit={async (next) => {
            const ok = await onEdit(next);
            if (ok) setEditing(false);
            return ok;
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <CommentContent
          content={comment.content}
          className={cn(
            isOwn &&
              "text-primary-foreground [&_a]:text-primary-foreground [&_a]:underline [&_code]:bg-primary-foreground/15 [&_code]:text-primary-foreground [&_pre]:bg-primary-foreground/10 [&_.rte-agent-mention]:border-primary-foreground/40 [&_.rte-agent-mention]:bg-primary-foreground/20 [&_.rte-agent-mention]:text-primary-foreground",
          )}
        />
      )}
    </div>
  );

  return (
    <div
      className={cn(
        "group flex w-full gap-2",
        isOwn ? "justify-end" : "justify-start",
      )}
    >
      {!isOwn ? (
        <Avatar className="mt-5 size-7 shrink-0">
          <AvatarFallback className="bg-primary/10 text-primary">
            {comment.author.icon ? (
              <span className="text-base leading-none">
                {comment.author.icon}
              </span>
            ) : (
              <Bot className="size-4" />
            )}
          </AvatarFallback>
        </Avatar>
      ) : null}

      <div
        className={cn(
          "flex min-w-0 flex-col gap-1",
          isOwn ? "max-w-[85%] items-end sm:max-w-[75%]" : "max-w-[80%] items-start",
        )}
      >
        {meta}
        <div
          className={cn(
            "flex w-full items-end gap-1",
            isOwn ? "flex-row-reverse" : "flex-row",
          )}
        >
          {bubble}
          {!editing ? actions : null}
        </div>
        {replying ? (
          <div className="mt-1 w-full rounded-lg border border-border/60 bg-background p-2">
            <CommentForm
              autoFocus
              rows={2}
              placeholder={
                isAgent
                  ? `Send a follow-up to ${comment.author.name}…`
                  : `Reply to ${comment.author.name}…`
              }
              submitLabel={isAgent ? "Send to agent" : "Reply"}
              busy={busy}
              onSubmit={onSubmitReply}
              onCancel={onCancelReply}
            />
          </div>
        ) : null}
      </div>

      {isOwn ? (
        <Avatar className="mt-5 size-7 shrink-0">
          <AvatarFallback>{initialsOf(comment.author.name)}</AvatarFallback>
        </Avatar>
      ) : null}
    </div>
  );
}
