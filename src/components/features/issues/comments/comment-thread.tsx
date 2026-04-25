"use client";

import { useState } from "react";

import type { CommentDTO } from "@/lib/validations/comment-schema";

import { CommentForm } from "./comment-form";
import { CommentItem } from "./comment-item";

type Props = {
  parent: CommentDTO;
  replies: CommentDTO[];
  currentUserId: string;
  isAdmin: boolean;
  busy: boolean;
  onReply: (parentId: string, content: string) => Promise<boolean>;
  onEdit: (commentId: string, content: string) => Promise<boolean>;
  onDelete: (commentId: string) => Promise<boolean>;
};

export function CommentThread({
  parent,
  replies,
  currentUserId,
  isAdmin,
  busy,
  onReply,
  onEdit,
  onDelete,
}: Props) {
  const [replying, setReplying] = useState(false);

  return (
    <div className="space-y-3">
      <CommentItem
        comment={parent}
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        canReply
        onReply={() => setReplying(true)}
        onEdit={(content) => onEdit(parent.id, content)}
        onDelete={() => onDelete(parent.id)}
      />
      {replies.length > 0 || replying ? (
        <div className="ml-10 space-y-3 border-l border-border/60 pl-4">
          {replies.map((reply) => (
            <CommentItem
              key={reply.id}
              comment={reply}
              currentUserId={currentUserId}
              isAdmin={isAdmin}
              canReply={false}
              onEdit={(content) => onEdit(reply.id, content)}
              onDelete={() => onDelete(reply.id)}
            />
          ))}
          {replying ? (
            <CommentForm
              autoFocus
              rows={2}
              placeholder="Write a reply…"
              submitLabel="Reply"
              busy={busy}
              onSubmit={async (content) => {
                const ok = await onReply(parent.id, content);
                if (ok) setReplying(false);
                return ok;
              }}
              onCancel={() => setReplying(false)}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
