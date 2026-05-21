"use client";

import {
  ArrowLeft,
  MessageSquarePlus,
  MoreHorizontal,
  PanelRight,
  Sparkles,
  Trash2,
} from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { IssueDrawer, useIssueDrawer } from "@/components/features/issues/issue-drawer";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ApiClientError,
  createIssueRequest,
  deleteIssueRequest,
  listIssuesRequest,
} from "@/lib/api-client";
import { formatDate } from "@/lib/date-format";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";
import { subscribe } from "@/lib/ws/client";
import { cn } from "@/lib/utils";

import { ChatMessages } from "./chat-messages";

const DEFAULT_TITLE = "New conversation";

type Props = {
  project: ProjectDTO;
  initialConversations: IssueDTO[];
};

type IssueStreamEvent =
  | { type: "issue.created"; issue: IssueDTO }
  | { type: "issue.updated"; issue: IssueDTO }
  | { type: "issue.deleted"; issueId: string };

export function ProjectChatLayout({ project, initialConversations }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlConversationId = searchParams.get("conversation");

  const [conversations, setConversations] = useState<IssueDTO[]>(
    sortByUpdatedDesc(initialConversations),
  );
  // Seed from the URL so a notification deep-link
  // (`/projects/:id/chat?conversation=:issueId`) opens the right thread.
  const [activeId, setActiveId] = useState<string | null>(urlConversationId);
  const [trackedUrlConversation, setTrackedUrlConversation] = useState<
    string | null
  >(urlConversationId);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Sync URL → state when the user navigates externally (browser back/forward
  // or another notification click while the page is already mounted).
  if (trackedUrlConversation !== urlConversationId) {
    setTrackedUrlConversation(urlConversationId);
    setActiveId(urlConversationId);
  }

  const selectConversation = useCallback(
    (id: string | null) => {
      setActiveId(id);
      setTrackedUrlConversation(id);
      const params = new URLSearchParams(searchParams.toString());
      if (id) params.set("conversation", id);
      else params.delete("conversation");
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  // Cross-tab sync via the shared project-issues stream. Conversations and
  // regular issues share the stream; we ignore non-conversation events here
  // (the project issues panel does the inverse for its kanban/list).
  useEffect(() => {
    return subscribe("project-issues", { projectId: project.id }, (payload) => {
      const event = payload as IssueStreamEvent;
      if (event.type === "issue.deleted") {
        setConversations((prev) => prev.filter((c) => c.id !== event.issueId));
        setActiveId((prev) => (prev === event.issueId ? null : prev));
        return;
      }
      if (event.issue.kind !== "conversation") return;
      if (event.type === "issue.created") {
        setConversations((prev) =>
          prev.some((c) => c.id === event.issue.id)
            ? prev
            : sortByUpdatedDesc([event.issue, ...prev]),
        );
        return;
      }
      // issue.updated
      setConversations((prev) => {
        const next = prev.some((c) => c.id === event.issue.id)
          ? prev.map((c) =>
              c.id === event.issue.id ? { ...c, ...event.issue } : c,
            )
          : [event.issue, ...prev];
        return sortByUpdatedDesc(next);
      });
    });
  }, [project.id]);

  // Refetch when the active conversation receives a new comment so the
  // sidebar's order/preview can resort. Comments stream is per-issue, so we
  // only listen for the active one — this is just opportunistic.
  useEffect(() => {
    if (!activeId) return;
    return subscribe(
      "issue-comments",
      { issueId: activeId },
      () => {
        void listIssuesRequest({
          projectId: project.id,
          kind: "conversation",
          pageSize: 100,
        })
          .then((page) => setConversations(sortByUpdatedDesc(page.items)))
          .catch(() => undefined);
      },
    );
  }, [activeId, project.id]);

  const handleCreate = useCallback(async () => {
    setCreating(true);
    setError(null);
    try {
      const issue = await createIssueRequest({
        projectId: project.id,
        title: DEFAULT_TITLE,
        kind: "conversation",
      });
      setConversations((prev) =>
        prev.some((c) => c.id === issue.id) ? prev : [issue, ...prev],
      );
      selectConversation(issue.id);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to start conversation",
      );
    } finally {
      setCreating(false);
    }
  }, [project.id, selectConversation]);

  const handleDelete = useCallback(
    async (id: string) => {
      setError(null);
      try {
        await deleteIssueRequest(id);
        setConversations((prev) => prev.filter((c) => c.id !== id));
        if (activeId === id) selectConversation(null);
      } catch (err) {
        setError(
          err instanceof ApiClientError ? err.message : "Failed to delete",
        );
      }
    },
    [activeId, selectConversation],
  );

  const active = activeId
    ? conversations.find((c) => c.id === activeId) ?? null
    : null;

  // IssueDrawer is rendered for the @-mention session-badge entry point so
  // users can open the underlying agent session without leaving the chat.
  // The drawer reads the URL `?issue=` param itself; we pre-load whichever
  // conversations we know about so it has a row to render.
  const onDrawerIssueUpdate = useCallback((updated: IssueDTO) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
    );
  }, []);

  const showChatPanel = Boolean(activeId);

  return (
    <IssueDrawer
      project={project}
      issues={conversations}
      onIssueUpdate={onDrawerIssueUpdate}
    >
      <div className="flex h-[calc(100dvh-3rem)] min-h-0 flex-col">
        {error ? (
          <div className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive">
            {error}
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1">
          <ConversationList
            conversations={conversations}
            activeId={activeId}
            onSelect={selectConversation}
            onNew={handleCreate}
            onDelete={handleDelete}
            creating={creating}
            className={cn(showChatPanel ? "hidden md:flex" : "flex")}
          />

          <div
            className={cn(
              "min-w-0 flex-1 md:flex",
              showChatPanel ? "flex" : "hidden md:flex",
            )}
          >
            {active ? (
              <ConversationView
                key={active.id}
                issue={active}
                onBack={() => selectConversation(null)}
                onDelete={handleDelete}
              />
            ) : (
              <EmptyState
                onNew={handleCreate}
                hasConversations={conversations.length > 0}
              />
            )}
          </div>
        </div>
      </div>
    </IssueDrawer>
  );
}

function sortByUpdatedDesc(items: IssueDTO[]): IssueDTO[] {
  return [...items].sort((a, b) =>
    a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
  );
}

function ConversationList({
  conversations,
  activeId,
  onSelect,
  onNew,
  onDelete,
  creating,
  className,
}: {
  conversations: IssueDTO[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  creating: boolean;
  className?: string;
}) {
  return (
    <aside
      className={cn(
        "w-full min-w-0 flex-col border-r border-border/60 bg-muted/20 md:w-72 md:shrink-0",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2.5">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Conversations</h2>
          <p className="text-[11px] text-muted-foreground">
            {conversations.length} total
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={creating}
          onClick={onNew}
          aria-label="Start new conversation"
        >
          <MessageSquarePlus />
          New
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-1.5">
        {conversations.length === 0 ? (
          <div className="m-3 rounded-md border border-dashed border-border/60 bg-background/40 p-4 text-center text-xs text-muted-foreground">
            No conversations yet. Click <span className="font-medium">New</span>{" "}
            to start one.
          </div>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {conversations.map((conv) => {
              const isActive = conv.id === activeId;
              return (
                <li key={conv.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect(conv.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(conv.id);
                      }
                    }}
                    className={cn(
                      "group flex cursor-pointer flex-col gap-0.5 rounded-md px-2.5 py-2 text-left transition-colors",
                      isActive ? "bg-accent text-foreground" : "hover:bg-accent/50",
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                        {conv.key}
                      </span>
                      <p className="line-clamp-1 flex-1 text-sm font-medium">
                        {conv.title}
                      </p>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          aria-label={`Actions for ${conv.title}`}
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            "flex size-6 items-center justify-center rounded text-muted-foreground transition-colors",
                            "hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            "opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                          )}
                        >
                          <MoreHorizontal className="size-3.5" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <DropdownMenuItem
                            onSelect={() => onDelete(conv.id)}
                            className="text-destructive focus:text-destructive [&_svg]:text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                            <span>Delete</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    <div className="flex items-center justify-end pt-0.5 text-[10px] text-muted-foreground">
                      <span>{formatDate(conv.updatedAt)}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}

function ConversationView({
  issue,
  onBack,
  onDelete,
}: {
  issue: IssueDTO;
  onBack?: () => void;
  onDelete?: (id: string) => void;
}) {
  const drawer = useIssueDrawer();

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-background">
      <header className="flex items-center gap-2 border-b border-border/60 px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
        {onBack ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onBack}
            aria-label="Back to conversations"
            className="md:hidden"
          >
            <ArrowLeft />
          </Button>
        ) : null}
        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
          {issue.key}
        </span>
        <h2 className="flex-1 truncate text-sm font-semibold tracking-tight">
          {issue.title}
        </h2>
        {drawer ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => drawer.openIssue(issue.id)}
            aria-label="Show conversation details and docs"
            title="Show details & docs"
          >
            <PanelRight />
          </Button>
        ) : null}
        {onDelete ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Actions for ${issue.title}`}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => onDelete(issue.id)}
                className="text-destructive focus:text-destructive [&_svg]:text-destructive"
              >
                <Trash2 className="size-3.5" />
                <span>Delete conversation</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </header>
      <div className="min-h-0 flex-1">
        <ChatMessages issueId={issue.id} />
      </div>
    </section>
  );
}

function EmptyState({
  onNew,
  hasConversations,
}: {
  onNew: () => void;
  hasConversations: boolean;
}) {
  return (
    <section className="flex min-w-0 flex-1 items-center justify-center bg-gradient-to-b from-background to-muted/30 px-4 py-8 sm:px-6 sm:py-12">
      <div className="max-w-md text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Sparkles className="size-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold tracking-tight">
          Project conversations
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Conversations are issues with type <code>conversation</code>. Mention
          an agent like <code>@agent-name</code> in a message to spawn a
          session inside this project.
        </p>
        <div className="mt-6 flex justify-center">
          <Button type="button" onClick={onNew}>
            <MessageSquarePlus />
            {hasConversations
              ? "Start another conversation"
              : "Start your first conversation"}
          </Button>
        </div>
      </div>
    </section>
  );
}
