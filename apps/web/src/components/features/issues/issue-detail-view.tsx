"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";

import { SessionTerminalPane } from "@/components/features/sessions/session-terminal-pane";
import { SessionsList } from "@/components/features/sessions/sessions-list";
import { SessionsViewToggle } from "@/components/features/sessions/sessions-view-toggle";
import { StartBuildingDialog } from "@/components/features/sessions/start-building-dialog";
import { useSessions } from "@/components/features/sessions/use-sessions";
import { useSessionsViewMode } from "@/components/features/sessions/use-sessions-view-mode";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { formatDateTime } from "@/lib/date-format";
import type { IssueDTO } from "@/lib/validations/issue-schema";

import { CommentsSection } from "./comments/comments-section";
import { AgentDocsSection, IssueDocsSection } from "./docs";
import {
  InlineDescription,
  InlinePriority,
  InlineStatus,
  InlineTitle,
  InlineType,
  useInlineIssue,
} from "./inline-issue-fields";
import { useIssueDrawer } from "./issue-drawer";
import { SubIssuesPanel } from "./sub-issues-panel";
import { useMarkQuestionSeen } from "./use-mark-question-seen";
import { useProjectIssueTypes } from "./use-project-issue-types";

type Props = {
  issue: IssueDTO;
};

export function IssueDetailView({ issue: initial }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const { issue, error, save, cleanupDialog } = useInlineIssue(initial);
  const drawer = useIssueDrawer();

  // Viewing the session detail page clears the agent's pending-question dot
  // (VIBE-281).
  useMarkQuestionSeen(issue.id, issue.agent?.hasPendingQuestion ?? false);
  const issueTypes = useProjectIssueTypes(issue.projectId);
  const {
    sessions,
    loading,
    error: sessionsError,
    busy,
    refetch,
    start,
    stop,
    remove,
    replaceSession,
  } = useSessions(issue.id);

  const { mode, setMode } = useSessionsViewMode();
  const [pickerOpen, setPickerOpen] = useState(false);

  const urlSessionId = searchParams.get("session");
  // Mirror ?session in local state so closing the terminal pane removes it
  // from the UI immediately. router.replace() wraps the URL update in a
  // transition (plus an RSC roundtrip), so reading selectedSessionId straight
  // from useSearchParams leaves the pane mounted until the transition
  // commits — long enough for React to log "rendering took too long" and for
  // the user to perceive the close button as broken.
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    urlSessionId,
  );
  const [trackedUrlSession, setTrackedUrlSession] = useState<string | null>(
    urlSessionId,
  );
  const [, startUrlSync] = useTransition();

  // Sync URL → local state when the URL changes (whether from outside
  // navigation or our own router.replace transition committing). trackedUrl
  // mirrors the *URL*, not the local pick — so we leave it alone in
  // setSelectedSession below and only update it here when urlSessionId
  // actually changes. For an external change (back/forward, PreviewButton),
  // this also propagates the new id into selectedSessionId.
  if (trackedUrlSession !== urlSessionId) {
    setTrackedUrlSession(urlSessionId);
    setSelectedSessionId(urlSessionId);
  }

  const selectedSession = selectedSessionId
    ? sessions.find((s) => s.id === selectedSessionId) ?? null
    : null;

  // CLI-runtime sessions mid-turn: their interactive terminal renders inline
  // as the last comment so the user can watch and approve tool prompts. The
  // card vanishes when the turn ends (agentRunStatus leaves "running") and the
  // agent's final comment takes its place.
  const liveCliSessions = sessions.filter(
    (s) =>
      s.agentRuntime === "cli" &&
      s.status === "running" &&
      s.agentRunStatus === "running",
  );

  // The PreviewButton (sibling component) creates a session via its own API
  // call and then sets `?session=<id>`. When that id isn't in our cached list
  // yet, refetch so the new session shows up and the terminal pane opens.
  useEffect(() => {
    if (!selectedSessionId || loading) return;
    if (sessions.some((s) => s.id === selectedSessionId)) return;
    void refetch();
  }, [selectedSessionId, sessions, loading, refetch]);

  // PreviewButton signals via window event when it starts/stops a preview
  // session, since it owns its own API calls outside this hook.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ issueId: string }>).detail;
      if (detail?.issueId === issue.id) void refetch();
    };
    window.addEventListener("vibe:sessions-changed", handler);
    return () => window.removeEventListener("vibe:sessions-changed", handler);
  }, [issue.id, refetch]);

  const setSelectedSession = useCallback(
    (id: string | null) => {
      setSelectedSessionId(id);
      startUrlSync(() => {
        const params = new URLSearchParams(searchParams.toString());
        if (id) params.set("session", id);
        else params.delete("session");
        const qs = params.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      });
    },
    [pathname, router, searchParams],
  );

  // Terminal view mode reuses the page's resizable split: with nothing
  // explicitly selected, fall back to the most recent session (sessions are
  // newest-first) so the terminal shows by default. Derived rather than pushed
  // to state/URL so it stays in sync without an effect and leaves the URL clean
  // until the user picks a session explicitly.
  const shownSession =
    selectedSession ?? (mode === "terminal" ? sessions[0] ?? null : null);

  // Closing the terminal clears an explicit selection; for the terminal-mode
  // default (no explicit pick) there's nothing in the URL to clear, so drop
  // back to list view instead.
  const closeTerminal = useCallback(() => {
    if (selectedSessionId) setSelectedSession(null);
    else setMode("list");
  }, [selectedSessionId, setSelectedSession, setMode]);

  function handleStart() {
    setPickerOpen(true);
  }

  async function handleDelete(id: string) {
    await remove(id);
    if (selectedSessionId === id) setSelectedSession(null);
  }

  const leftPane = (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <header className="space-y-3 border-b border-border/60 p-4 sm:p-5">
        {issue.parent ? (
          <button
            type="button"
            onClick={() => drawer?.openIssue(issue.parent!.id)}
            className="-mt-1 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:text-foreground"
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
          className="text-lg font-semibold tracking-tight sm:text-xl"
        />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <InlineStatus
            value={issue.status}
            onSave={(status) => save({ status })}
          />
          <InlinePriority
            value={issue.priority}
            onSave={(priority) => save({ priority })}
          />
          <InlineType
            value={issue.typeId}
            issueTypes={issueTypes}
            onSave={(typeId) => save({ typeId })}
          />
        </div>
        <p className="text-xs text-muted-foreground" suppressHydrationWarning>
          Updated {formatDateTime(issue.updatedAt)}
        </p>
      </header>

      <section className="space-y-2 border-b border-border/60 p-4 sm:p-5">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Description
        </h2>
        <InlineDescription
          value={issue.description}
          projectId={issue.projectId}
          onSave={(description) => save({ description })}
        />
      </section>

      <section className="border-b border-border/60 p-4 sm:p-5">
        <IssueDocsSection issueId={issue.id} />
      </section>

      <section className="border-b border-border/60 p-4 sm:p-5">
        <AgentDocsSection issueId={issue.id} />
      </section>

      <section className="border-b border-border/60 p-4 sm:p-5">
        <SubIssuesPanel parent={issue} />
      </section>

      <div className="p-4 sm:p-5">
        <SessionsList
          sessions={sessions}
          loading={loading}
          busy={busy}
          error={sessionsError}
          selectedSessionId={shownSession?.id ?? null}
          onStart={handleStart}
          onSelect={setSelectedSession}
          headerExtras={<SessionsViewToggle value={mode} onChange={setMode} />}
        />
      </div>

      <StartBuildingDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        issue={issue}
        start={start}
        busy={busy}
        onCreated={(s) => setSelectedSession(s.id)}
      />

      <div className="border-t border-border/60 p-4 sm:p-5">
        <CommentsSection
          issueId={issue.id}
          liveCliSessions={liveCliSessions}
          sessionsBusy={busy}
          onStopSession={(id) => void stop(id)}
          onExpandSession={setSelectedSession}
        />
      </div>

      {error ? (
        <p className="px-4 pb-4 text-sm text-destructive sm:px-5 sm:pb-5" role="alert">
          {error}
        </p>
      ) : null}
      {cleanupDialog}
    </div>
  );

  if (!shownSession) {
    return <div className="h-full min-h-0">{leftPane}</div>;
  }

  // On small screens the horizontal split is unusable — stack vertically and
  // make the terminal pane fill most of the height. On md+ keep the
  // resizable split layout.
  return (
    <>
      <div className="flex h-full min-h-0 flex-col md:hidden">
        <div className="min-h-0 flex-1 overflow-hidden">
          <SessionTerminalPane
            session={shownSession}
            busy={busy}
            onStop={stop}
            onDelete={handleDelete}
            onClose={closeTerminal}
            onSessionUpdate={replaceSession}
          />
        </div>
      </div>
      <ResizablePanelGroup
        direction="horizontal"
        autoSaveId="issue-detail"
        className="hidden h-full min-h-0 md:flex"
      >
        <ResizablePanel
          id="issue-info"
          order={1}
          defaultSize={28}
          minSize={15}
          maxSize={70}
          className="!overflow-hidden"
        >
          {leftPane}
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel
          id="issue-terminal"
          order={2}
          defaultSize={72}
          minSize={20}
          className="!overflow-hidden"
        >
          <SessionTerminalPane
            session={shownSession}
            busy={busy}
            onStop={stop}
            onDelete={handleDelete}
            onClose={closeTerminal}
            onSessionUpdate={replaceSession}
          />
        </ResizablePanel>
      </ResizablePanelGroup>
    </>
  );
}
