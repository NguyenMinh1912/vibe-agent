"use client";

import {
  Bot,
  ChevronDown,
  CircleDot,
  Loader2,
  Send,
  Sparkles,
  Square,
  User,
  Wrench,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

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
import { cn } from "@/lib/utils";
import type {
  AgentMode,
  AgentModel,
  SessionDTO,
} from "@/lib/validations/session-schema";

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
  const prevRunStatusRef = useRef(runStatus);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [transcript.length]);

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

  async function handleSend() {
    const prompt = draft.trim();
    if (!prompt || isRunning || busy) return;
    setDraft("");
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

      <div
        ref={scrollerRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4"
      >
        {transcript.length === 0 ? (
          <EmptyState />
        ) : (
          transcript.map((item) => (
            <TranscriptRow key={item.id} item={item} />
          ))
        )}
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

function TranscriptRow({ item }: { item: TranscriptItem }) {
  switch (item.kind) {
    case "system":
      return (
        <div className="rounded-md border border-dashed border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <CircleDot className="size-3" />
            <span className="font-medium">Session started</span>
          </div>
          {item.model ? (
            <div className="mt-1 font-mono">model: {item.model}</div>
          ) : null}
          {item.cwd ? (
            <div className="font-mono">cwd: {item.cwd}</div>
          ) : null}
        </div>
      );
    case "user_text":
      return (
        <Bubble role="user">
          <div className="whitespace-pre-wrap break-words">{item.text}</div>
        </Bubble>
      );
    case "assistant_text":
      return (
        <Bubble role="assistant">
          <div className="whitespace-pre-wrap break-words">{item.text}</div>
        </Bubble>
      );
    case "tool_use":
      return (
        <div className="ml-8 rounded-md border border-border/60 bg-muted/20 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Wrench className="size-3" />
            <span className="font-medium text-foreground">{item.name}</span>
            <span className="font-mono opacity-60">
              {item.toolUseId.slice(0, 8)}
            </span>
          </div>
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-muted-foreground">
            {formatToolInput(item.input)}
          </pre>
        </div>
      );
    case "tool_result":
      return (
        <div
          className={cn(
            "ml-8 rounded-md border px-3 py-2 text-xs",
            item.isError
              ? "border-destructive/40 bg-destructive/10"
              : "border-border/60 bg-muted/10",
          )}
        >
          <div className="flex items-center gap-2 text-muted-foreground">
            <span className="font-medium">
              {item.isError ? "tool error" : "tool result"}
            </span>
            <span className="font-mono opacity-60">
              {item.toolUseId.slice(0, 8)}
            </span>
          </div>
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-muted-foreground">
            {item.content}
          </pre>
        </div>
      );
    case "result":
      return (
        <div
          className={cn(
            "rounded-md border px-3 py-2 text-xs",
            item.isError
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-[color:var(--success)]/30 bg-[color:var(--success)]/5",
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Run {item.subtype}</span>
            {typeof item.durationMs === "number" ? (
              <span className="text-muted-foreground">
                {(item.durationMs / 1000).toFixed(1)}s
              </span>
            ) : null}
            {typeof item.totalCostUsd === "number" ? (
              <span className="text-muted-foreground">
                ${item.totalCostUsd.toFixed(4)}
              </span>
            ) : null}
            {typeof item.numTurns === "number" ? (
              <span className="text-muted-foreground">
                {item.numTurns} turns
              </span>
            ) : null}
          </div>
          {item.text ? (
            <div className="mt-1 whitespace-pre-wrap break-words text-foreground">
              {item.text}
            </div>
          ) : null}
        </div>
      );
    case "error":
      return (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {item.message}
        </div>
      );
  }
}

function Bubble({
  role,
  children,
}: {
  role: "user" | "assistant";
  children: React.ReactNode;
}) {
  const isUser = role === "user";
  return (
    <div className={cn("flex gap-2", isUser && "flex-row-reverse")}>
      <div
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground",
          isUser ? "bg-primary/10" : "bg-muted",
        )}
      >
        {isUser ? <User className="size-3.5" /> : <Bot className="size-3.5" />}
      </div>
      <div
        className={cn(
          "max-w-[85%] rounded-lg px-3 py-2 text-sm",
          isUser
            ? "bg-primary text-primary-foreground"
            : "bg-muted text-foreground",
        )}
      >
        {children}
      </div>
    </div>
  );
}

function formatToolInput(input: unknown): string {
  if (input == null) return "";
  if (typeof input === "string") return input;
  try {
    return JSON.stringify(input, null, 2);
  } catch {
    return String(input);
  }
}
