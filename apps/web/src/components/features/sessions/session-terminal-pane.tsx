"use client";

import {
  Bot,
  Check,
  Copy,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";

import { TerminalQuickActions } from "@/components/features/terminal/terminal-quick-actions";
import { TerminalView } from "@/components/features/terminal/terminal-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { resumeAgentInTerminalRequest } from "@/lib/api-client";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { AgentPanel } from "./agent-panel";
import { SessionStatusLine } from "./session-status-line";
import { statusBadgeVariant } from "./status";

type Props = {
  session: SessionDTO;
  busy: boolean;
  onStop: (id: string) => Promise<void> | void;
  onDelete: (id: string) => Promise<void> | void;
  onClose?: () => void;
  onSessionUpdate?: (session: SessionDTO) => void;
};

export function SessionTerminalPane({
  session,
  busy,
  onStop,
  onDelete,
  onClose,
  onSessionUpdate,
}: Props) {
  const isPreview = session.kind === "preview";
  // CLI-runtime agents (claude `cli`, `codex`) drive their work in the PTY
  // itself, so the terminal is the primary surface. Preview sessions are
  // terminal-only too. SDK agents default to the headless agent panel.
  const isCli =
    session.agentRuntime === "cli" || session.agentRuntime === "codex";
  const defaultTab = isPreview || isCli ? "terminal" : "agent";
  const [tab, setTab] = useState<"agent" | "terminal">(defaultTab);
  const [prevSessionId, setPrevSessionId] = useState(session.id);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  if (prevSessionId !== session.id) {
    setPrevSessionId(session.id);
    setTab(defaultTab);
    setConfirmDeleteOpen(false);
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    try {
      await onDelete(session.id);
    } finally {
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  }

  async function handleResumeInTerminal() {
    if (!session.agentClaudeSessionId || !session.processName) return;
    setTab("terminal");
    // Server builds the resume command so it can prefix CLAUDE_CONFIG_DIR
    // for custom-provider agents — without it the resumed CLI loses the
    // provider's config dir and falls back to the default account.
    try {
      await resumeAgentInTerminalRequest(session.id);
    } catch {
      // surface nothing — the user can re-click or type manually.
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "agent" | "terminal")}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background px-2 py-2 sm:gap-3 sm:px-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <TabsList>
              {isPreview || isCli ? null : (
                <TabsTrigger value="agent">
                  <Bot className="size-3.5" />{" "}
                  <span className="hidden sm:inline">Headless agent</span>
                  <span className="sm:hidden">Agent</span>
                </TabsTrigger>
              )}
              <TabsTrigger value="terminal">
                <TerminalIcon className="size-3.5" /> Terminal
              </TabsTrigger>
            </TabsList>
            <span
              className={
                isPreview
                  ? "hidden truncate text-xs font-medium text-muted-foreground sm:inline"
                  : "hidden truncate font-mono text-xs text-muted-foreground sm:inline"
              }
            >
              {isPreview
                ? "Preview"
                : (session.branchName ?? session.id.slice(0, 8))}
            </span>
            <Badge variant={statusBadgeVariant(session.status)}>
              {session.status}
            </Badge>
            {session.worktreePath ? (
              <span className="hidden min-w-0 sm:inline-flex">
                <WorktreePath path={session.worktreePath} />
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy || session.status !== "running"}
              onClick={() => void onStop(session.id)}
              aria-label="Stop session"
              className="px-2 sm:px-3"
            >
              <Square className="size-3.5" />
              <span className="hidden sm:inline">Stop</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setConfirmDeleteOpen(true)}
              aria-label="Delete session"
              className="px-2 sm:px-3"
            >
              <Trash2 className="size-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </Button>
            {onClose ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onClose}
                title="Close"
              >
                <X className="size-4" />
                <span className="sr-only">Close</span>
              </Button>
            ) : null}
          </div>
        </div>

        {isPreview || isCli ? null : (
          <TabsContent value="agent" forceMount className="overflow-hidden">
            <AgentPanel
              session={session}
              onResumeInTerminal={handleResumeInTerminal}
              onSessionUpdate={onSessionUpdate}
            />
          </TabsContent>
        )}
        <TabsContent value="terminal" className="overflow-hidden">
          <div className="flex h-full min-h-0 flex-col overflow-hidden">
            <TerminalQuickActions sessionId={session.id} />
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <div className="absolute inset-0">
                <TerminalView sessionId={session.id} />
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      <SessionStatusLine session={session} />

      <Dialog
        open={confirmDeleteOpen}
        onOpenChange={(next) => {
          if (deleting) return;
          setConfirmDeleteOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this session?</DialogTitle>
            <DialogDescription>
              {isPreview
                ? "The preview session will be stopped and removed. This action cannot be undone."
                : "The session will be stopped and removed. The issue's git worktree stays put for sibling sessions. This action cannot be undone."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirmDeleteOpen(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function WorktreePath({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(path);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard may be unavailable in non-secure contexts; ignore
    }
  }

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-w-0 flex-1 items-center gap-1 truncate rounded px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Copy worktree path"
          >
            <span className="truncate">{path}</span>
            {copied ? (
              <Check className="size-3 shrink-0" />
            ) : (
              <Copy className="size-3 shrink-0" />
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {copied ? "Copied!" : "Copy worktree path"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
