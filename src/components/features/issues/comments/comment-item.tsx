"use client";

import { MoreHorizontal, Pencil, Reply, Trash2 } from "lucide-react";
import { useState } from "react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { CommentDTO } from "@/lib/validations/comment-schema";

import { CommentForm } from "./comment-form";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}

type Props = {
  comment: CommentDTO;
  currentUserId: string;
  isAdmin: boolean;
  canReply: boolean;
  onReply?: () => void;
  onEdit: (content: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  className?: string;
};

export function CommentItem({
  comment,
  currentUserId,
  isAdmin,
  canReply,
  onReply,
  onEdit,
  onDelete,
  className,
}: Props) {
  const [editing, setEditing] = useState(false);
  const isAuthor = comment.author.id === currentUserId;
  const canEdit = isAuthor;
  const canDelete = isAuthor || isAdmin;
  const edited = comment.updatedAt !== comment.createdAt;

  return (
    <div className={cn("flex gap-3", className)}>
      <Avatar className="size-7 shrink-0">
        <AvatarFallback>{initialsOf(comment.author.name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-medium">{comment.author.name}</span>
          <span className="text-xs text-muted-foreground">
            {dateFormat.format(new Date(comment.createdAt))}
            {edited ? " · edited" : null}
          </span>
          <div className="ml-auto flex items-center gap-1">
            {canReply && onReply ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onReply}
                className="h-7 gap-1 px-2 text-xs text-muted-foreground"
              >
                <Reply className="size-3.5" />
                Reply
              </Button>
            ) : null}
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
        ) : (
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
            {comment.content}
          </p>
        )}
      </div>
    </div>
  );
}
