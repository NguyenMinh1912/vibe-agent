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

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDateTime } from "@/lib/date-format";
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

import { AgentQuestionComment } from "./agent-question-comment";
import { CommentAttachments } from "./comment-attachments";
import { CommentContent } from "./comment-content";
import { CommentForm } from "./comment-form";
import { useSwipeToReply } from "./use-swipe-to-reply";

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
  // First existing reply to this comment, if any. Drives the
  // already-answered state of agent_question_comment renderings so the
  // picker locks once a reply has been posted.
  firstReply?: CommentDTO;
  currentUserId: string;
  isAdmin: boolean;
  replying: boolean;
  busy: boolean;
  onStartReply: () => void;
  onCancelReply: () => void;
  onSubmitReply: (
    content: string,
    attachmentIds: string[],
  ) => Promise<boolean>;
  onEdit: (content: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  onOpenSession?: (sessionId: string) => void;
  className?: string;
};

export function CommentItem({
  comment,
  parent,
  firstReply,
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
  className,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const isAgent = comment.actorType === "agent";
  const isQuestion = comment.type === "agent_question_comment";
  const isAuthor = !isAgent && comment.author.id === currentUserId;
  // Lock editing/deletion on agent-question comments — they carry
  // structured `data` the UI relies on and have no useful edit flow.
  const canEdit = isAuthor && !isQuestion;
  const canDelete = (isAuthor || isAdmin) && !isQuestion;
  const edited = comment.updatedAt !== comment.createdAt;

  const swipe = useSwipeToReply({
    enabled: !replying && !editing && !isQuestion,
    onTrigger: onStartReply,
  });

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(comment.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard may be unavailable in non-secure contexts; ignore
    }
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="relative" {...swipe.handlers}>
        {swipe.enabled && swipe.offset > 0 ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 flex items-center"
            style={{ width: swipe.offset }}
          >
            <div
              className={cn(
                "flex size-7 items-center justify-center rounded-full transition-colors",
                swipe.isPastThreshold
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground",
              )}
            >
              <Reply className="size-3.5" />
            </div>
          </div>
        ) : null}
        <div
          className="flex gap-3"
          style={
            swipe.enabled && swipe.offset > 0
              ? {
                  transform: `translate3d(${swipe.offset}px, 0, 0)`,
                  transition: "transform 0ms",
                }
              : {
                  transform: "translate3d(0, 0, 0)",
                  transition: "transform 180ms ease-out",
                }
          }
        >
        <Avatar className="size-7 shrink-0">
          <AvatarFallback
            className={isAgent ? "bg-primary/10 text-primary" : undefined}
          >
            {isAgent ? (
              comment.author.icon ? (
                <span className="text-base leading-none">
                  {comment.author.icon}
                </span>
              ) : (
                <Bot className="size-4" />
              )
            ) : (
              initialsOf(comment.author.name)
            )}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 space-y-1">
          {parent ? (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <CornerDownRight className="size-3" />
              <span>Replying to</span>
              <span className="font-medium text-foreground/80">
                {parent.author.name}
              </span>
              <span className="truncate">— “{snippet(parent.content)}”</span>
            </p>
          ) : null}
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-medium">{comment.author.name}</span>
            {isAgent ? (
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                Agent
              </Badge>
            ) : null}
            {isAgent && comment.sessionStatus ? (
              (() => {
                const s = STATUS_BADGE[comment.sessionStatus];
                const sessionId = comment.sessionId;
                const clickable = Boolean(sessionId && onOpenSession);
                const badge = (
                  <Badge
                    variant={s.variant}
                    className={cn(
                      "h-5 px-1.5 text-[10px]",
                      clickable &&
                        "cursor-pointer transition-opacity hover:opacity-80",
                    )}
                  >
                    <s.Icon className={s.iconClass} />
                    {s.label}
                  </Badge>
                );
                if (!clickable || !sessionId) return badge;
                return (
                  <button
                    type="button"
                    onClick={() => onOpenSession?.(sessionId)}
                    className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    title="Open agent session"
                    aria-label="Open agent session"
                  >
                    {badge}
                  </button>
                );
              })()
            ) : null}
            <span className="text-xs text-muted-foreground">
              {formatDateTime(comment.createdAt)}
              {edited ? " · edited" : null}
            </span>
            <div className="ml-auto flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleCopy}
                className="size-7 text-muted-foreground"
                aria-label={copied ? "Copied" : "Copy comment"}
                title={copied ? "Copied!" : "Copy comment"}
              >
                {copied ? (
                  <Check className="size-3.5" />
                ) : (
                  <Copy className="size-3.5" />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onStartReply}
                disabled={replying}
                className="h-7 gap-1 px-2 text-xs text-muted-foreground"
              >
                <Reply className="size-3.5" />
                Reply
              </Button>
              {canEdit || canDelete ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-label="Comment actions"
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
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
          </div>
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
          ) : isQuestion ? (
            <AgentQuestionComment
              data={comment.data}
              fallback={<CommentContent content={comment.content} />}
              existingReply={
                firstReply
                  ? {
                      id: firstReply.id,
                      content: firstReply.content,
                      createdAt: firstReply.createdAt,
                    }
                  : null
              }
              // The POST /comments handler rejects replies-to-agent while
              // the linked session is still running, so disable submit in
              // that case rather than surfacing a 409 to the user.
              disabled={comment.sessionStatus === "running"}
              busy={busy}
              onSubmit={(content) => onSubmitReply(content, [])}
            />
          ) : (
            <>
              {comment.content ? (
                <CommentContent content={comment.content} />
              ) : null}
              <CommentAttachments attachments={comment.attachments} />
            </>
          )}
        </div>
      </div>
      </div>
      {replying ? (
        <div className="ml-10 space-y-1">
          {isAgent ? (
            <p className="text-xs text-muted-foreground">
              Sends your reply back to the agent in this session.
            </p>
          ) : null}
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
            enableAttachments
            onSubmit={onSubmitReply}
            onCancel={onCancelReply}
          />
        </div>
      ) : null}
    </div>
  );
}
