"use client";

import { Maximize2, Trash2, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from "react";

import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SessionsSection } from "@/components/features/sessions";
import { useSessions } from "@/components/features/sessions/use-sessions";
import { formatDateTime } from "@/lib/date-format";
import { cn } from "@/lib/utils";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";
import { subscribe } from "@/lib/ws/client";

import { CommentsSection } from "./comments/comments-section";
import { CreatePrButton } from "./create-pr-button";
import { DeleteIssueDialog } from "./delete-issue-dialog";
import { AgentDocsSection, IssueDocsSection } from "./docs";
import { GitDiffButton } from "./git-diff/git-diff-button";
import { useMarkQuestionSeen } from "./use-mark-question-seen";
import {
  InlineDescription,
  InlinePriority,
  InlineStatus,
  InlineTitle,
  useInlineIssue,
} from "./inline-issue-fields";
import { IssuePrSection } from "./issue-pr-section";
import { OpenInTerminalButton } from "./open-in-terminal-button";
import { OpenInVSCodeButton } from "./open-in-vscode-button";
import { OpenOnlineEditorButton } from "./open-online-editor-button";
import { PreviewButton } from "./preview-button";
import { SubIssuesPanel } from "./sub-issues-panel";
import { useDrawerWidth } from "./use-drawer-width";

type IssueDrawerControl = {
  openIssue: (issueId: string) => void;
};

type IssueStreamEvent =
  | { type: "issue.created"; issue: IssueDTO }
  | { type: "issue.updated"; issue: IssueDTO }
  | { type: "issue.deleted"; issueId: string };

const IssueDrawerControlContext = createContext<IssueDrawerControl | null>(
  null,
);

export function useIssueDrawer(): IssueDrawerControl | null {
  return useContext(IssueDrawerControlContext);
}

type Props = {
  project: ProjectDTO;
  issues: IssueDTO[];
  onIssueUpdate?: (updated: IssueDTO) => void;
  // Renders inside the drawer's provider so list rows / kanban cards can
  // call `openIssue()` from context. Without this, opening relies on a
  // URL change to fire the URL→state sync — which is a no-op when the URL
  // already points at the clicked issue (e.g. after closing the drawer
  // while the URL transition is still pending).
  children?: React.ReactNode;
};

export function IssueDrawer({
  project,
  issues,
  onIssueUpdate,
  children,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlIssueId = searchParams.get("issue");
  const urlSessionId = searchParams.get("session");
  // Mirror URL params in local state so closing the (nested) drawers updates
  // the controlled `open` prop immediately. router.replace() is wrapped in a
  // transition that also triggers an RSC roundtrip, so reading `open`
  // straight from useSearchParams leaves the Sheet open until the transition
  // commits — long enough for React to log a "rendering took too long"
  // warning and for the user to perceive the drawer as stuck.
  const [issueId, setIssueId] = useState<string | null>(urlIssueId);
  const [sessionId, setSessionId] = useState<string | null>(urlSessionId);
  const [trackedUrlIssue, setTrackedUrlIssue] = useState<string | null>(
    urlIssueId,
  );
  const [trackedUrlSession, setTrackedUrlSession] = useState<string | null>(
    urlSessionId,
  );
  const [, startUrlSync] = useTransition();

  // Sync URL → local state when the URL changes from outside (browser
  // back/forward, programmatic push from a link). Local edits already
  // updated the matching tracked value to the new URL value, so this only
  // fires when the URL diverges from what we last saw.
  if (trackedUrlIssue !== urlIssueId) {
    setTrackedUrlIssue(urlIssueId);
    setIssueId(urlIssueId);
  }
  if (trackedUrlSession !== urlSessionId) {
    setTrackedUrlSession(urlSessionId);
    setSessionId(urlSessionId);
  }

  const issue = issueId ? issues.find((i) => i.id === issueId) ?? null : null;
  const open = Boolean(issueId);

  // Opening the drawer is the "user has seen the agent's question" signal —
  // clear the pending-question dot (VIBE-281).
  useMarkQuestionSeen(issueId, issue?.agent?.hasPendingQuestion ?? false);

  const syncUrl = useCallback(
    (next: { issue: string | null; session: string | null }) => {
      startUrlSync(() => {
        const params = new URLSearchParams(searchParams.toString());
        if (next.issue) params.set("issue", next.issue);
        else params.delete("issue");
        if (next.session) params.set("session", next.session);
        else params.delete("session");
        const qs = params.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      });
    },
    [pathname, router, searchParams],
  );

  const close = useCallback(() => {
    setIssueId(null);
    setSessionId(null);
    syncUrl({ issue: null, session: null });
  }, [syncUrl]);

  const openIssue = useCallback(
    (id: string) => {
      // Mirror the close() pattern: drive local state synchronously so the
      // Sheet flips open immediately, then push the URL update through the
      // transition. We also bump trackedUrlIssue to the same id so the
      // render-phase URL→state sync below treats this as already-applied
      // and doesn't fight us if the URL takes a tick to catch up.
      setIssueId(id);
      setTrackedUrlIssue(id);
      syncUrl({ issue: id, session: sessionId });
    },
    [sessionId, syncUrl],
  );

  const drawerControl = useMemo<IssueDrawerControl>(
    () => ({ openIssue }),
    [openIssue],
  );

  const { width, resizing, startResize } = useDrawerWidth();

  const setSelectedSession = useCallback(
    (id: string | null) => {
      setSessionId(id);
      syncUrl({ issue: issueId, session: id });
    },
    [issueId, syncUrl],
  );

  // Live-sync the open issue from the shared project-issues stream so edits
  // made elsewhere (other tabs, kanban drag, server-driven status flips)
  // reach the drawer body without a manual refresh. Some parents (circle
  // panel, chat layout) don't subscribe to this stream themselves, so the
  // drawer owns its own subscription rather than relying on the caller.
  useEffect(() => {
    return subscribe(
      "project-issues",
      { projectId: project.id },
      (payload) => {
        const event = payload as IssueStreamEvent;
        if (event.type === "issue.updated") {
          onIssueUpdate?.(event.issue);
          return;
        }
        if (event.type === "issue.deleted") {
          if (event.issueId === issueId) {
            close();
          }
        }
      },
    );
  }, [project.id, issueId, onIssueUpdate, close]);

  return (
    <IssueDrawerControlContext.Provider value={drawerControl}>
      {children}
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <SheetContent
          side="right"
          className="flex flex-col p-0"
          style={{ maxWidth: `${width}px` }}
          aria-describedby={undefined}
        >
          {/* Drag handle pinned to the left edge to resize the drawer. Hidden
              on touch/narrow viewports where the drawer fills the screen. */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize issue drawer"
            onPointerDown={startResize}
            className={cn(
              "absolute inset-y-0 left-0 z-20 hidden w-1.5 -translate-x-1/2 cursor-col-resize touch-none sm:block",
              "after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-transparent after:transition-colors hover:after:bg-primary/60",
              resizing && "after:bg-primary/60",
            )}
          />
          <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
            <p className="shrink-0 text-xs uppercase tracking-wide text-muted-foreground">
              Issue
            </p>
            <div className="-mr-1 ml-auto flex min-w-0 items-center gap-1 overflow-x-auto pl-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {issue ? (
                // Key by issue.id so action buttons that fetch per-issue
                // state (e.g. PreviewButton's running/stopped indicator)
                // remount with fresh state instead of flashing the
                // previously opened issue's status.
                <Fragment key={issue.id}>
                  <PreviewButton issueId={issue.id} project={project} />
                  <GitDiffButton issueId={issue.id} />
                  <CreatePrButton
                    issueId={issue.id}
                    projectId={project.id}
                    defaultTitle={issue.title}
                    defaultBody={issue.description ?? ""}
                    existingPrUrl={issue.prUrl}
                    prCreationStatus={issue.prCreationStatus}
                    prCreationError={issue.prCreationError}
                    onCreated={(url) =>
                      onIssueUpdate?.({ ...issue, prUrl: url })
                    }
                  />
                  <OpenOnlineEditorButton
                    projectId={project.id}
                    issueId={issue.id}
                  />
                  <OpenInVSCodeButton issueId={issue.id} />
                  <OpenInTerminalButton issueId={issue.id} onOpened={close} />
                  <DeleteIssueAction issue={issue} onDeleted={close} />
                  <span
                    aria-hidden
                    className="mx-1 h-4 w-px shrink-0 bg-border/60"
                  />
                  <Button
                    asChild
                    variant="ghost"
                    size="icon-sm"
                    title="Open full detail"
                  >
                    <Link href={`/projects/${project.id}/issues/${issue.id}`}>
                      <Maximize2 className="size-4" />
                      <span className="sr-only">Open full detail</span>
                    </Link>
                  </Button>
                </Fragment>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={close}
                title="Close"
              >
                <X className="size-4" />
                <span className="sr-only">Close</span>
              </Button>
            </div>
          </div>

          {issue ? (
            // Remount on issue change so async sections (comments, sessions,
            // docs, PR) reset to their loading state instead of flashing the
            // previously opened issue's data while new data fetches.
            <DrawerBody
              key={issue.id}
              issue={issue}
              selectedSessionId={sessionId}
              onSelectSession={setSelectedSession}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
              <SheetTitle className="text-base">Issue not found</SheetTitle>
              <p>It may have been deleted or moved.</p>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </IssueDrawerControlContext.Provider>
  );
}

function DrawerBody({
  issue: initial,
  selectedSessionId,
  onSelectSession,
}: {
  issue: IssueDTO;
  selectedSessionId: string | null;
  onSelectSession: (sessionId: string | null) => void;
}) {
  const { issue, error, save, cleanupDialog } = useInlineIssue(initial);
  const drawer = useIssueDrawer();
  const sessions = useSessions(issue.id);

  // CLI-runtime sessions mid-turn render their interactive terminal inline as
  // the last comment so the user can watch and approve tool prompts from the
  // drawer too. The card vanishes when the turn ends (agentRunStatus leaves
  // "running") and the agent's final comment takes its place.
  const liveCliSessions = sessions.sessions.filter(
    (s) =>
      s.agentRuntime === "cli" &&
      s.status === "running" &&
      s.agentRunStatus === "running",
  );

  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
      <SheetTitle className="sr-only">{issue.title}</SheetTitle>
      {issue.parent ? (
        <button
          type="button"
          onClick={() => drawer?.openIssue(issue.parent!.id)}
          className="-mb-2 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
        >
          <span aria-hidden>←</span>
          <span className="font-mono">{issue.parent.key}</span>
          <span className="truncate" title={issue.parent.title}>
            {issue.parent.title}
          </span>
        </button>
      ) : null}
      <InlineTitle
        value={issue.title}
        onSave={(title) => save({ title })}
        className="text-lg font-semibold leading-tight"
      />
      <dl className="grid grid-cols-[5rem_1fr] items-center gap-y-2 text-sm sm:grid-cols-[6rem_1fr]">
        <dt className="text-muted-foreground">Status</dt>
        <dd>
          <InlineStatus
            value={issue.status}
            onSave={(status) => save({ status })}
          />
        </dd>
        <dt className="text-muted-foreground">Priority</dt>
        <dd>
          <InlinePriority
            value={issue.priority}
            onSave={(priority) => save({ priority })}
          />
        </dd>
        <dt className="text-muted-foreground">Updated</dt>
        <dd>{formatDateTime(issue.updatedAt)}</dd>
        <dt className="text-muted-foreground">Created</dt>
        <dd>{formatDateTime(issue.createdAt)}</dd>
      </dl>
      <div className="space-y-2">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          Description
        </p>
        <InlineDescription
          value={issue.description}
          projectId={issue.projectId}
          onSave={(description) => save({ description })}
        />
      </div>
      <IssueDocsSection issueId={issue.id} />
      <AgentDocsSection issueId={issue.id} />
      <SubIssuesPanel parent={issue} />
      <IssuePrSection issue={issue} />
      <SessionsSection
        issue={issue}
        controller={sessions}
        selectedSessionId={selectedSessionId}
        onSelectSession={onSelectSession}
      />
      <div className="border-t border-border/60 pt-5">
        <CommentsSection
          issueId={issue.id}
          liveCliSessions={liveCliSessions}
          sessionsBusy={sessions.busy}
          onStopSession={(id) => void sessions.stop(id)}
          onExpandSession={onSelectSession}
        />
      </div>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {cleanupDialog}
    </div>
  );
}

function DeleteIssueAction({
  issue,
  onDeleted,
}: {
  issue: IssueDTO;
  onDeleted: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const tooltip = "Delete issue";

  return (
    <>
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setOpen(true)}
              aria-label={tooltip}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{tooltip}</TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <DeleteIssueDialog
        open={open}
        onOpenChange={setOpen}
        issueIds={[issue.id]}
        issueTitle={issue.title}
        onDeleted={() => {
          onDeleted();
          router.refresh();
        }}
      />
    </>
  );
}
