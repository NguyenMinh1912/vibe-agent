"use client";

import { useMemo } from "react";

import { useAuth } from "@/components/features/auth";

import { CommentForm } from "./comment-form";
import { CommentThread } from "./comment-thread";
import { useComments } from "./use-comments";

type Props = {
  issueId: string;
};

export function CommentsSection({ issueId }: Props) {
  const { user } = useAuth();
  const { comments, loading, error, busy, create, edit, remove } =
    useComments(issueId);

  const threads = useMemo(() => {
    const top = comments.filter((c) => c.parentId === null);
    const repliesByParent = new Map<string, typeof comments>();
    for (const c of comments) {
      if (c.parentId) {
        const arr = repliesByParent.get(c.parentId) ?? [];
        arr.push(c);
        repliesByParent.set(c.parentId, arr);
      }
    }
    return top.map((parent) => ({
      parent,
      replies: repliesByParent.get(parent.id) ?? [],
    }));
  }, [comments]);

  if (!user) return null;
  const isAdmin = user.role === "admin";

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          Comments
        </p>
        {!loading && comments.length > 0 ? (
          <span className="text-xs text-muted-foreground">
            {comments.length}
          </span>
        ) : null}
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading comments…</p>
      ) : threads.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No comments yet. Be the first to start the discussion.
        </p>
      ) : (
        <ul className="space-y-5">
          {threads.map(({ parent, replies }) => (
            <li key={parent.id}>
              <CommentThread
                parent={parent}
                replies={replies}
                currentUserId={user.id}
                isAdmin={isAdmin}
                busy={busy}
                onReply={async (parentId, content) => {
                  const created = await create({ content, parentId });
                  return Boolean(created);
                }}
                onEdit={async (commentId, content) =>
                  edit(commentId, { content })
                }
                onDelete={remove}
              />
            </li>
          ))}
        </ul>
      )}

      <CommentForm
        rows={3}
        busy={busy}
        onSubmit={async (content) => {
          const created = await create({ content });
          return Boolean(created);
        }}
      />

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
