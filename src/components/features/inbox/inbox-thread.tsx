"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useAuth } from "@/components/features/auth";
import { CommentForm } from "@/components/features/issues/comments/comment-form";
import { CommentItem } from "@/components/features/issues/comments/comment-item";
import { useComments } from "@/components/features/issues/comments/use-comments";
import { CreatePrButton } from "@/components/features/issues/create-pr-button";
import { GitDiffButton } from "@/components/features/issues/git-diff/git-diff-button";
import {
  IssueCleanDialog,
  isEndStatus,
} from "@/components/features/issues/issue-clean-dialog";
import {
  InlinePriority,
  InlineStatus,
} from "@/components/features/issues/inline-issue-fields";
import { OpenInTerminalButton } from "@/components/features/issues/open-in-terminal-button";
import { OpenInVSCodeButton } from "@/components/features/issues/open-in-vscode-button";
import { PreviewButton } from "@/components/features/issues/preview-button";
import { Button } from "@/components/ui/button";
import {
  ApiClientError,
  getProjectRequest,
  updateIssueRequest,
} from "@/lib/api-client";
import type { CommentDTO } from "@/lib/validations/comment-schema";
import type {
  InboxIssueDTO,
  IssueDTO,
  IssueStatus,
  UpdateIssueInput,
} from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

type Props = {
  issue: InboxIssueDTO;
  onActivity?: (issueId: string, at: string, latest: CommentDTO) => void;
  onIssueUpdate?: (updated: IssueDTO) => void;
};

export function InboxThread({ issue, onActivity, onIssueUpdate }: Props) {
  const { user } = useAuth();
  const { comments, loading, error, busy, create, edit, remove } = useComments(
    issue.id,
  );
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [project, setProject] = useState<ProjectDTO | null>(null);
  const [cleanupForStatus, setCleanupForStatus] = useState<IssueStatus | null>(
    null,
  );
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastReportedRef = useRef<string | null>(null);

  // PreviewButton requires the full project DTO; the inbox list only carries
  // projectId/projectName, so fetch the project lazily when a thread opens.
  // The parent keys this component by issue.id, so state resets on switch.
  useEffect(() => {
    let cancelled = false;
    void getProjectRequest(issue.projectId)
      .then((p) => {
        if (!cancelled) setProject(p);
      })
      .catch(() => {
        // Swallow — the preview button just won't render until we have it.
      });
    return () => {
      cancelled = true;
    };
  }, [issue.projectId]);

  const saveIssue = useCallback(
    async (patch: UpdateIssueInput) => {
      setSaveError(null);
      const previousStatus = issue.status;
      try {
        const updated = await updateIssueRequest(issue.id, patch);
        onIssueUpdate?.(updated);
        if (
          updated.status !== previousStatus &&
          isEndStatus(updated.status)
        ) {
          setCleanupForStatus(updated.status);
        }
        return true;
      } catch (err) {
        setSaveError(
          err instanceof ApiClientError ? err.message : "Failed to save",
        );
        return false;
      }
    },
    [issue.id, issue.status, onIssueUpdate],
  );

  const byId = useMemo(() => {
    const map = new Map<string, CommentDTO>();
    for (const c of comments) map.set(c.id, c);
    return map;
  }, [comments]);

  // Auto-scroll to the bottom when the comments list grows so the newest
  // message is always in view, like a chat client.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [comments.length, issue.id]);

  // Notify the parent when a newer comment arrives so the inbox list can
  // resort and bump this issue to the top.
  useEffect(() => {
    if (comments.length === 0) return;
    const latest = comments[comments.length - 1];
    if (!latest) return;
    const key = `${latest.id}:${latest.updatedAt}`;
    if (lastReportedRef.current === key) return;
    lastReportedRef.current = key;
    onActivity?.(issue.id, latest.createdAt, latest);
  }, [comments, issue.id, onActivity]);

  if (!user) return null;
  const isAdmin = user.role === "admin";

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="border-b border-border/60">
        <div className="px-5 pt-3">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
            {issue.projectName}
          </p>
          <h2 className="truncate text-base font-semibold">{issue.title}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-1 px-3 py-2">
          <InlineStatus
            value={issue.status}
            onSave={(status) => saveIssue({ status })}
          />
          <InlinePriority
            value={issue.priority}
            onSave={(priority) => saveIssue({ priority })}
          />
          <div className="ml-auto flex items-center gap-1">
            {project ? (
              <PreviewButton issueId={issue.id} project={project} />
            ) : null}
            <GitDiffButton issueId={issue.id} />
            <CreatePrButton
              issueId={issue.id}
              defaultTitle={issue.title}
              defaultBody={issue.description ?? ""}
              existingPrUrl={issue.prUrl}
              onCreated={(url) =>
                onIssueUpdate?.({ ...issue, prUrl: url })
              }
            />
            <OpenInVSCodeButton issueId={issue.id} />
            <OpenInTerminalButton issueId={issue.id} />
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link
                href={`/projects/${issue.projectId}/issues/${issue.id}`}
                className="gap-1"
              >
                Open issue
                <ExternalLink className="size-3.5" />
              </Link>
            </Button>
          </div>
        </div>
        {saveError ? (
          <p
            className="px-5 pb-2 text-xs text-destructive"
            role="alert"
          >
            {saveError}
          </p>
        ) : null}
      </header>

      <div
        ref={scrollerRef}
        className="flex-1 min-h-0 overflow-y-auto px-5 py-4"
      >
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading messages…</p>
        ) : comments.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
            <p className="text-sm font-medium">No messages yet</p>
            <p className="text-xs text-muted-foreground">
              Start the conversation below.
            </p>
          </div>
        ) : (
          <ul className="space-y-5">
            {comments.map((comment) => (
              <li key={comment.id}>
                <CommentItem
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
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-border/60 bg-background px-5 py-3">
        <CommentForm
          rows={2}
          busy={busy}
          placeholder="Send a message… mention an agent with @name"
          submitLabel="Send"
          onSubmit={async (content) => {
            const created = await create({ content });
            return Boolean(created);
          }}
        />
        {error ? (
          <p className="mt-2 text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <IssueCleanDialog
        open={cleanupForStatus !== null}
        onOpenChange={(next) => {
          if (!next) setCleanupForStatus(null);
        }}
        issueId={issue.id}
        status={cleanupForStatus ?? issue.status}
      />
    </section>
  );
}
