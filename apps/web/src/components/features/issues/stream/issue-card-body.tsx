"use client";

import { useState } from "react";

import { SessionsSection } from "@/components/features/sessions";
import { useSessions } from "@/components/features/sessions/use-sessions";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateShort } from "@/lib/date-format";
import { cn } from "@/lib/utils";
import type { IssueDTO, UpdateIssueInput } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { CommentsSection } from "../comments/comments-section";
import { CreatePrButton } from "../create-pr-button";
import { DeleteIssueDialog } from "../delete-issue-dialog";
import { AgentDocsSection, IssueDocsSection } from "../docs";
import { GitDiffButton } from "../git-diff/git-diff-button";
import {
  InlineDescription,
  InlinePriority,
  InlineType,
} from "../inline-issue-fields";
import { IssuePrSection } from "../issue-pr-section";
import { OpenInTerminalButton } from "../open-in-terminal-button";
import { OpenInVSCodeButton } from "../open-in-vscode-button";
import { OpenOnlineEditorButton } from "../open-online-editor-button";
import { PreviewButton } from "../preview-button";
import { SubIssuesPanel } from "../sub-issues-panel";
import { useProjectIssueTypes } from "../use-project-issue-types";

import { type IssueCardTab, useIssueCardTab } from "./use-issue-card-tab";

type Props = {
  issue: IssueDTO;
  project: ProjectDTO;
  // When true, the body opens on the Details tab regardless of the page-wide
  // default — used for freshly created issues so they don't drop into Sessions.
  forceDetailsTab?: boolean;
  onSave: (patch: UpdateIssueInput) => Promise<boolean> | void;
  onIssueUpdate?: (next: IssueDTO) => void;
  onDeleted?: (deletedIds: string[]) => void;
};

// Mounted only when the parent card is open. Spinning the sessions /
// comments hooks up only on demand keeps a grid of collapsed cards
// cheap — see plan §8.
export function IssueCardBody({
  issue,
  project,
  forceDetailsTab = false,
  onSave,
  onIssueUpdate,
  onDeleted,
}: Props) {
  const sessions = useSessions(issue.id);
  const issueTypes = useProjectIssueTypes(issue.projectId);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Seed each card's active tab from the page-wide default. The body mounts
  // only when the card opens, so reopening a card picks up the current default;
  // after that, switching tabs here stays local to this card. Freshly created
  // issues override this to Details so they don't open straight into Sessions.
  const { defaultTab } = useIssueCardTab();
  const [tab, setTab] = useState<IssueCardTab>(
    forceDetailsTab ? "details" : defaultTab,
  );

  // CLI-runtime sessions mid-turn render their interactive terminal inline
  // as the last comment — same behaviour as the drawer. The card disappears
  // when the turn ends and the agent's final comment takes its place.
  const liveCliSessions = sessions.sessions.filter(
    (s) =>
      s.agentRuntime === "cli" &&
      s.status === "running" &&
      s.agentRunStatus === "running",
  );

  return (
    <div className="space-y-5 px-4 py-4">
      {/* VIBE-292: quick-action toolbar pinned to the top of the scrollable
          body so Diff / Create PR / open-in-editor stay one click away no
          matter how far the user has scrolled. Negative margins pull it
          flush with the card edges; bg-card masks content sliding under. */}
      <div className="sticky top-0 z-10 -mx-4 -mt-4 border-b border-border/60 bg-card px-4 py-2">
        <div className="-mr-1 flex min-w-0 items-center gap-1 overflow-x-auto pl-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
            onCreated={(url) => onIssueUpdate?.({ ...issue, prUrl: url })}
          />
          <OpenOnlineEditorButton projectId={project.id} issueId={issue.id} />
          <OpenInVSCodeButton issueId={issue.id} />
          <OpenInTerminalButton issueId={issue.id} />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn(
              "ml-auto h-7 text-xs text-muted-foreground hover:text-destructive",
            )}
            onClick={() => setDeleteOpen(true)}
          >
            Delete
          </Button>
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as IssueCardTab)}
        className="space-y-4"
      >
        <TabsList>
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="comments">Comments</TabsTrigger>
          <TabsTrigger value="sessions">Sessions</TabsTrigger>
        </TabsList>

        <TabsContent value="details" className="space-y-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <InlinePriority
              value={issue.priority}
              onSave={async (priority) => Boolean(await onSave({ priority }))}
            />
            <InlineType
              value={issue.typeId}
              issueTypes={issueTypes}
              onSave={async (typeId) => Boolean(await onSave({ typeId }))}
            />
            <span className="ml-auto shrink-0 whitespace-nowrap">
              Updated {formatDateShort(issue.updatedAt)}
            </span>
          </div>

          <div className="space-y-1">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Description
            </p>
            <InlineDescription
              value={issue.description}
              projectId={issue.projectId}
              onSave={(description) => onSave({ description })}
            />
          </div>

          <IssueDocsSection issueId={issue.id} />
          <AgentDocsSection issueId={issue.id} />
          <SubIssuesPanel parent={issue} />
          <IssuePrSection issue={issue} />
        </TabsContent>

        <TabsContent value="sessions">
          <SessionsSection issue={issue} controller={sessions} />
        </TabsContent>

        <TabsContent value="comments">
          <CommentsSection
            issueId={issue.id}
            liveCliSessions={liveCliSessions}
            sessionsBusy={sessions.busy}
            stickyCompactForm
            onStopSession={(id) => void sessions.stop(id)}
          />
        </TabsContent>
      </Tabs>

      <DeleteIssueDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        issueIds={[issue.id]}
        issueTitle={issue.title}
        onDeleted={(ids) => {
          setDeleteOpen(false);
          onDeleted?.(ids);
        }}
      />
    </div>
  );
}
