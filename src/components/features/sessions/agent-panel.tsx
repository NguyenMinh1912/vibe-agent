"use client";

import {
  ArrowDown,
  Bot,
  ChevronDown,
  CircleDot,
  Loader2,
  Send,
  Sparkles,
  Square,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { getSessionRequest } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import type { TranscriptItem } from "@/lib/sessions/agent-mapper";
import type {
  AgentMode,
  AgentModel,
  SessionDTO,
} from "@/lib/validations/session-schema";

import { TranscriptRow } from "./agent-message";
import { useAgent } from "./use-agent";

const MODELS: Array<{ value: AgentModel; label: string; hint: string }> = [
  { value: "claude-opus-4-7", label: "Opus 4.7", hint: "Most capable" },
  { value: "claude-sonnet-4-6", label: "Sonnet 4.6", hint: "Balanced" },
  { value: "claude-haiku-4-5", label: "Haiku 4.5", hint: "Fastest" },
];

const MODES: Array<{ value: AgentMode; label: string; hint: string }> = [
  { value: "plan", label: "Plan", hint: "Read-only, propose a plan" },
  { value: "auto-edit", label: "Auto edit", hint: "Apply edits automatically" },
  { value: "ask", label: "Ask", hint: "Confirm before each action" },
];

type Props = {
  session: SessionDTO;
  onResumeInTerminal?: () => void | Promise<void>;
  onSessionUpdate?: (session: SessionDTO) => void;
};

export function AgentPanel({
  session,
  onResumeInTerminal,
  onSessionUpdate,
}: Props) {
  const { transcript, runStatus, error, busy, send, cancel } = useAgent(
    session.id,
  );
  const [model, setModel] = useState<AgentModel>(
    session.agentModel ?? "claude-sonnet-4-6",
  );
  const [mode, setMode] = useState<AgentMode>(session.agentMode ?? "ask");
  const [draft, setDraft] = useState("");
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const prevRunStatusRef = useRef(runStatus);

  const handleScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const distanceFromBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom < 64;
    stickToBottomRef.current = atBottom;
    setShowJumpToBottom(!atBottom && el.scrollHeight > el.clientHeight + 200);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    if (stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [transcript]);

  useEffect(() => {
    const wasRunning = prevRunStatusRef.current === "running";
    prevRunStatusRef.current = runStatus;
    if (!wasRunning || runStatus === "running") return;
    if (!onSessionUpdate) return;
    // The run just finished — the server may have stored a fresh
    // agentClaudeSessionId. Pull the updated DTO so the resume button
    // can light up.
    void (async () => {
      try {
        const fresh = await getSessionRequest(session.id);
        onSessionUpdate(fresh);
      } catch {
        // Best-effort; the next user action will refetch.
      }
    })();
  }, [runStatus, session.id, onSessionUpdate]);

  const isRunning = runStatus === "running";

  const jumpToBottom = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    stickToBottomRef.current = true;
    setShowJumpToBottom(false);
  }, []);

  async function handleSend() {
    const prompt = draft.trim();
    if (!prompt || isRunning || busy) return;
    setDraft("");
    stickToBottomRef.current = true;
    await send(prompt, model, mode);
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2">
        <ModelPicker value={model} onChange={setModel} disabled={isRunning} />
        <ModePicker value={mode} onChange={setMode} disabled={isRunning} />
        <div className="ml-auto flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!session.agentClaudeSessionId || !onResumeInTerminal}
            onClick={() => void onResumeInTerminal?.()}
            title={
              session.agentClaudeSessionId
                ? "Resume this headless session in the terminal"
                : "Send a message first to create a headless session"
            }
            className="h-7 gap-1.5 px-2 text-xs"
          >
            <Sparkles className="size-3.5" />
            Open in terminal
          </Button>
          <RunStatusBadge status={runStatus} />
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollerRef}
          onScroll={handleScroll}
          className="absolute inset-0 space-y-2 overflow-y-auto px-4 py-4"
        >
          {transcript.length === 0 ? (
            <EmptyState />
          ) : (
            transcript.map((item) => (
              <TranscriptRow key={item.id} item={item} />
            ))
          )}
          {isRunning ? (
            <ThinkingIndicator transcript={transcript} />
          ) : null}
        </div>
        {showJumpToBottom ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={jumpToBottom}
            className="absolute bottom-3 left-1/2 h-7 -translate-x-1/2 gap-1.5 rounded-full px-3 text-xs shadow-md"
          >
            <ArrowDown className="size-3.5" />
            Jump to latest
          </Button>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="shrink-0 border-t border-destructive/40 bg-destructive/10 px-4 py-2 text-xs text-destructive"
        >
          {error}
        </div>
      ) : null}

      <div className="shrink-0 border-t border-border/60 p-3">
        <div className="flex items-end gap-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="Message the headless agent…  (⌘/Ctrl+Enter to send)"
            rows={3}
            disabled={isRunning || busy}
            className="resize-none font-mono text-xs"
          />
          {isRunning ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void cancel()}
            >
              <Square className="size-3.5" /> Stop
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={busy || draft.trim().length === 0}
              onClick={() => void handleSend()}
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
              Send
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
      <Bot className="size-8 opacity-60" />
      <p>No agent activity yet.</p>
      <p className="text-xs">
        Pick a model and mode, then send a message to run Claude in headless
        mode against this session&apos;s worktree.
      </p>
    </div>
  );
}

function ThinkingIndicator({
  transcript,
}: {
  transcript: TranscriptItem[];
}) {
  const activity = describeActivity(transcript);
  return (
    <div className="flex items-center gap-2 rounded-md border border-border/50 bg-muted/40 px-3 py-2 text-xs">
      <span className="relative flex size-2.5 shrink-0 items-center justify-center">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/60" />
        <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
      </span>
      <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
      <span className="text-foreground">{activity}</span>
      <span className="ml-1 inline-flex gap-0.5 text-primary">
        <span className="animate-pulse [animation-delay:0ms]">.</span>
        <span className="animate-pulse [animation-delay:150ms]">.</span>
        <span className="animate-pulse [animation-delay:300ms]">.</span>
      </span>
    </div>
  );
}

function describeActivity(transcript: TranscriptItem[]): string {
  for (let i = transcript.length - 1; i >= 0; i--) {
    const item = transcript[i];
    if (item.kind === "tool_call" && !item.result) {
      return `Running ${item.name}`;
    }
    if (item.kind === "assistant_text" || item.kind === "tool_call") {
      break;
    }
  }
  return "Thinking";
}

function RunStatusBadge({ status }: { status: string }) {
  const variant: React.ComponentProps<typeof Badge>["variant"] =
    status === "running"
      ? "warning"
      : status === "succeeded"
        ? "success"
        : status === "failed"
          ? "destructive"
          : status === "cancelled"
            ? "muted"
            : "outline";
  return (
    <Badge variant={variant}>
      {status === "running" ? (
        <Loader2 className="size-3 animate-spin" />
      ) : (
        <CircleDot className="size-3" />
      )}
      {status}
    </Badge>
  );
}

function ModelPicker({
  value,
  onChange,
  disabled,
}: {
  value: AgentModel;
  onChange: (v: AgentModel) => void;
  disabled?: boolean;
}) {
  const current = MODELS.find((m) => m.value === value) ?? MODELS[1];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className="h-7 gap-1.5 px-2 text-xs"
        >
          <span className="text-muted-foreground">Model:</span>
          <span>{current.label}</span>
          <ChevronDown className="size-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Model</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {MODELS.map((m) => (
          <DropdownMenuItem key={m.value} onSelect={() => onChange(m.value)}>
            <div className="flex flex-col">
              <span>{m.label}</span>
              <span className="text-xs text-muted-foreground">{m.hint}</span>
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ModePicker({
  value,
  onChange,
  disabled,
}: {
  value: AgentMode;
  onChange: (v: AgentMode) => void;
  disabled?: boolean;
}) {
  const current = MODES.find((m) => m.value === value) ?? MODES[2];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className="h-7 gap-1.5 px-2 text-xs"
        >
          <span className="text-muted-foreground">Mode:</span>
          <span>{current.label}</span>
          <ChevronDown className="size-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Permission mode</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {MODES.map((m) => (
          <DropdownMenuItem key={m.value} onSelect={() => onChange(m.value)}>
            <div className="flex flex-col">
              <span>{m.label}</span>
              <span className="text-xs text-muted-foreground">{m.hint}</span>
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
