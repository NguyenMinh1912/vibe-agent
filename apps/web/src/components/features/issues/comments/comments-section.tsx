"use client";

import { useMemo, useState } from "react";

import { useAuth } from "@/components/features/auth";
import { Button } from "@/components/ui/button";
import type { CommentDTO } from "@/lib/validations/comment-schema";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { CommentAgentDrawer } from "./comment-agent-drawer";
import { CommentForm } from "./comment-form";
import { CommentItem } from "./comment-item";
import { LiveAgentTerminalComment } from "./live-agent-terminal-comment";
import { useComments } from "./use-comments";

const PAGE_SIZE = 4;

type Props = {
  issueId: string;
  // CLI-runtime sessions currently mid-turn on this issue. Each renders a
  // live interactive terminal as the last thread item; the card disappears
  // when the turn ends and the agent's final comment takes its place.
  liveCliSessions?: SessionDTO[];
  sessionsBusy?: boolean;
  onStopSession?: (id: string) => void;
  onExpandSession?: (id: string) => void;
};

export function CommentsSection({
  issueId,
  liveCliSessions = [],
  sessionsBusy = false,
  onStopSession,
  onExpandSession,
}: Props) {
  const { user } = useAuth();
  const { comments, loading, error, busy, create, edit, remove } =
    useComments(issueId);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [openSessionId, setOpenSessionId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const byId = useMemo(() => {
    const map = new Map<string, CommentDTO>();
    for (const c of comments) map.set(c.id, c);
    return map;
  }, [comments]);

  // First reply per parent — drives the locked / "answered" state on
  // agent_question_comment renderings. Comments arrive ordered by
  // createdAt so first-seen wins.
  const firstReplyByParent = useMemo(() => {
    const map = new Map<string, CommentDTO>();
    for (const c of comments) {
      if (c.parentId && !map.has(c.parentId)) map.set(c.parentId, c);
    }
    return map;
  }, [comments]);

  const visibleComments = useMemo(() => {
    if (showAll || comments.length <= PAGE_SIZE) return comments;
    return comments.slice(-PAGE_SIZE);
  }, [comments, showAll]);

  const hiddenCount = showAll ? 0 : Math.max(0, comments.length - PAGE_SIZE);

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
      ) : comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No comments yet. Be the first to start the discussion.
        </p>
      ) : (
        <div className="space-y-5">
          {hiddenCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setShowAll(true)}
            >
              View {hiddenCount} more comment{hiddenCount !== 1 ? "s" : ""}
            </Button>
          )}
          <ul className="space-y-5">
            {visibleComments.map((comment) => (
              <li key={comment.id}>
                <CommentItem
                  comment={comment}
                  parent={
                    comment.parentId ? byId.get(comment.parentId) : undefined
                  }
                  firstReply={firstReplyByParent.get(comment.id)}
                  currentUserId={user.id}
                  isAdmin={isAdmin}
                  replying={replyingTo === comment.id}
                  busy={busy}
                  onStartReply={() => setReplyingTo(comment.id)}
                  onCancelReply={() => setReplyingTo(null)}
                  onSubmitReply={async (content) => {
                    const created = await create({
                      content,
                      parentId: comment.id,
                    });
                    if (created) setReplyingTo(null);
                    return Boolean(created);
                  }}
                  onEdit={(content) => edit(comment.id, { content })}
                  onDelete={() => remove(comment.id)}
                  onOpenSession={setOpenSessionId}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {liveCliSessions.length > 0 ? (
        <ul className="space-y-5">
          {liveCliSessions.map((session) => (
            <li key={session.id}>
              <LiveAgentTerminalComment
                session={session}
                autoFocus={liveCliSessions.length === 1}
                busy={sessionsBusy}
                onStop={(id) => onStopSession?.(id)}
                onExpand={(id) => onExpandSession?.(id)}
              />
            </li>
          ))}
        </ul>
      ) : null}

      <CommentForm
        rows={3}
        busy={busy}
        onSubmit={async (content) => {
          const created = await create({ content });
          if (created && /(?:^|\s)@[A-Za-z0-9_.-]+/.test(content)) {
            window.dispatchEvent(
              new CustomEvent("vibe:session-loading", {
                detail: { issueId },
              }),
            );
          }
          return Boolean(created);
        }}
      />

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <CommentAgentDrawer
        sessionId={openSessionId}
        onClose={() => setOpenSessionId(null)}
      />
    </section>
  );
}
