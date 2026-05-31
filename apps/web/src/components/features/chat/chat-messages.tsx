"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useAuth } from "@/components/features/auth";
import { CommentAgentDrawer } from "@/components/features/issues/comments/comment-agent-drawer";
import { CommentForm } from "@/components/features/issues/comments/comment-form";
import { LiveAgentTerminalComment } from "@/components/features/issues/comments/live-agent-terminal-comment";
import { useComments } from "@/components/features/issues/comments/use-comments";
import { useSessions } from "@/components/features/sessions/use-sessions";
import type { CommentDTO } from "@/lib/validations/comment-schema";

import { ChatMessage } from "./chat-message";

type Props = {
  issueId: string;
};

export function ChatMessages({ issueId }: Props) {
  const { user } = useAuth();
  const { comments, loading, error, busy, create, edit, remove } =
    useComments(issueId);
  const sessions = useSessions(issueId);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [openSessionId, setOpenSessionId] = useState<string | null>(null);

  // CLI-runtime sessions mid-turn render their interactive terminal inline as
  // the last thread item so the user can watch and approve tool prompts from
  // the chat conversation, just like the issue drawer. The card vanishes when
  // the turn ends (agentRunStatus leaves "running") and the agent's final
  // comment takes its place.
  const liveCliSessions = sessions.sessions.filter(
    (s) =>
      s.agentRuntime === "cli" &&
      s.status === "running" &&
      s.agentRunStatus === "running",
  );

  const byId = useMemo(() => {
    const map = new Map<string, CommentDTO>();
    for (const c of comments) map.set(c.id, c);
    return map;
  }, [comments]);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastCountRef = useRef(0);
  const lastIssueRef = useRef(issueId);
  const stickyRef = useRef(true);

  // Track whether the user is pinned to the bottom. We auto-scroll on new
  // messages only when they were already there — same trick most chat apps
  // use so reading older history isn't interrupted by incoming messages.
  function onScroll() {
    const el = scrollerRef.current;
    if (!el) return;
    const distanceFromBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight;
    stickyRef.current = distanceFromBottom < 80;
  }

  // Count live terminals alongside comments so a session appearing mid-turn
  // scrolls into view too (it renders below the last comment).
  const itemCount = comments.length + liveCliSessions.length;

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const issueChanged = lastIssueRef.current !== issueId;
    const countGrew = itemCount > lastCountRef.current;
    if (issueChanged || (countGrew && stickyRef.current)) {
      el.scrollTop = el.scrollHeight;
    }
    lastCountRef.current = itemCount;
    lastIssueRef.current = issueId;
  }, [itemCount, issueId]);

  // Reset sticky state when switching conversations so we start pinned to
  // the bottom regardless of where the previous scroll ended.
  useEffect(() => {
    stickyRef.current = true;
  }, [issueId]);

  if (!user) return null;
  const isAdmin = user.role === "admin";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={scrollerRef}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto px-3 py-4 sm:px-5 sm:py-6"
      >
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          {loading ? (
            <p className="text-center text-sm text-muted-foreground">
              Loading messages…
            </p>
          ) : comments.length === 0 && liveCliSessions.length === 0 ? (
            <EmptyChatState />
          ) : (
            comments.map((comment) => (
              <ChatMessage
                key={comment.id}
                comment={comment}
                parent={
                  comment.parentId ? byId.get(comment.parentId) : undefined
                }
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
            ))
          )}

          {liveCliSessions.map((session) => (
            <LiveAgentTerminalComment
              key={session.id}
              session={session}
              autoFocus={liveCliSessions.length === 1}
              busy={sessions.busy}
              onStop={(id) => void sessions.stop(id)}
              onExpand={setOpenSessionId}
            />
          ))}

          {error ? (
            <p
              className="text-center text-sm text-destructive"
              role="alert"
            >
              {error}
            </p>
          ) : null}
        </div>
      </div>

      <div className="border-t border-border/60 bg-background/95 px-3 py-3 backdrop-blur sm:px-5">
        <div className="mx-auto max-w-3xl">
          <CommentForm
            rows={2}
            busy={busy}
            placeholder="Message… mention an agent with @name"
            submitLabel="Send"
            onSubmit={async (content) => {
              const created = await create({ content });
              if (created && /(?:^|\s)@[A-Za-z0-9_.-]+/.test(content)) {
                window.dispatchEvent(
                  new CustomEvent("vibe:session-loading", {
                    detail: { issueId },
                  }),
                );
              }
              // Always pin back to the bottom after sending our own message.
              stickyRef.current = true;
              return Boolean(created);
            }}
          />
        </div>
      </div>

      <CommentAgentDrawer
        sessionId={openSessionId}
        onClose={() => setOpenSessionId(null)}
      />
    </div>
  );
}

function EmptyChatState() {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Sparkles className="size-5" />
      </div>
      <p className="text-sm font-medium">No messages yet</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Send a message — mention an agent with{" "}
        <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
          @name
        </code>{" "}
        to spawn a session.
      </p>
    </div>
  );
}
