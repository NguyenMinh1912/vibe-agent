"use client";

import {
  ArrowDown,
  Bot,
  ChevronDown,
  CircleDot,
  Cpu,
  ListTodo,
  Loader2,
  Send,
  Sparkles,
  Square,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  getAgentRequest,
  getAiProviderRequest,
  getSessionRequest,
} from "@/lib/api-client";
import type { ProviderModelDTO } from "@/lib/validations/ai-provider-schema";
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  getModelContextWindow,
  type AgentTodoItem,
  type AgentTokenUsage,
  type TranscriptItem,
} from "@/lib/sessions/agent-mapper";
import type {
  AgentMode,
  AgentModel,
  SessionDTO,
} from "@/lib/validations/session-schema";

import { TranscriptRow } from "./agent-message";
import { useAgent } from "./use-agent";
import { useAgentContextUsage } from "./use-agent-context-usage";
import { SlashCommandPicker } from "./slash-command-picker";
import {
  detectSlashTrigger,
  filterCommands,
  findCommand,
  parseCommand,
  type SlashCommandContext,
  type SlashCommandSpec,
  type SlashTriggerState,
} from "./slash-commands";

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
  const {
    transcript,
    summary,
    runStatus,
    error,
    busy,
    send,
    cancel,
    hasMore,
    loadingMore,
    initialLoading,
    loadMore,
  } = useAgent(session.id);
  const [model, setModel] = useState<AgentModel>(
    session.agentModel ?? "claude-sonnet-4-6",
  );
  const [mode, setMode] = useState<AgentMode>(session.agentMode ?? "ask");
  // Map of agentId → that agent's provider models. Cached so swapping
  // sessions doesn't refetch, and a session without an agent simply has
  // no entry. Driven by the async loader below; never mutated synchronously
  // in render or the effect body.
  const [modelsByAgent, setModelsByAgent] = useState<
    Record<string, ProviderModelDTO[]>
  >({});
  const availableModels = useMemo(
    () =>
      session.agentId ? (modelsByAgent[session.agentId] ?? []) : [],
    [session.agentId, modelsByAgent],
  );
  const availableModelNames = useMemo(
    () => availableModels.map((m) => m.name),
    [availableModels],
  );

  // Resolve the picker options from the agent's provider. With user-defined
  // providers the old hardcoded list is gone, so the picker only offers
  // models that exist on the chosen provider.
  useEffect(() => {
    const agentId = session.agentId;
    if (!agentId) return;
    if (modelsByAgent[agentId]) return;
    let cancelled = false;
    void (async () => {
      try {
        const agent = await getAgentRequest(agentId);
        if (cancelled) return;
        const provider = await getAiProviderRequest(agent.aiProviderId);
        if (cancelled) return;
        setModelsByAgent((prev) => ({ ...prev, [agentId]: provider.models }));
        if (
          provider.models.length > 0 &&
          !provider.models.some((m) => m.name === model)
        ) {
          setModel(provider.models[0].name);
        }
      } catch {
        if (cancelled) return;
        setModelsByAgent((prev) => ({ ...prev, [agentId]: [] }));
      }
    })();
    return () => {
      cancelled = true;
    };
    // intentionally only re-run when the agent identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.agentId]);
  const [draft, setDraft] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // Open-state for the four header dropdowns is lifted so slash commands
  // can pop them programmatically (e.g. typing `/context` opens the
  // breakdown without touching the toolbar).
  const [contextOpen, setContextOpen] = useState(false);
  const [todosOpen, setTodosOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  // Active `/<query>` trigger token in the draft. Null means the picker
  // is hidden.
  const [slashTrigger, setSlashTrigger] = useState<SlashTriggerState | null>(
    null,
  );
  const [slashHighlight, setSlashHighlight] = useState(0);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const prevRunStatusRef = useRef(runStatus);
  // Records `scrollHeight` right before a load-more pass so the
  // post-render layout effect can re-anchor `scrollTop` and stop the
  // viewport from jumping to the very top when older messages are
  // prepended.
  const preLoadScrollRef = useRef<{ height: number; top: number } | null>(null);
  const transcriptCountRef = useRef(0);

  const handleScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const distanceFromBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom < 64;
    stickToBottomRef.current = atBottom;
    setShowJumpToBottom(!atBottom && el.scrollHeight > el.clientHeight + 200);
    // Page in older events when the user reaches the top and there's
    // more to fetch. We capture the current geometry so the layout
    // effect below can hold the viewport in place after the prepend.
    if (
      el.scrollTop < 64 &&
      hasMore &&
      !loadingMore &&
      !initialLoading
    ) {
      preLoadScrollRef.current = {
        height: el.scrollHeight,
        top: el.scrollTop,
      };
      void loadMore();
    }
  }, [hasMore, loadingMore, initialLoading, loadMore]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const prevCount = transcriptCountRef.current;
    transcriptCountRef.current = transcript.length;
    const prepended =
      preLoadScrollRef.current !== null && transcript.length > prevCount;
    if (prepended) {
      const snapshot = preLoadScrollRef.current!;
      preLoadScrollRef.current = null;
      // Keep the message the user was looking at fixed: shift scrollTop
      // by exactly the height the prepended rows added.
      el.scrollTop = snapshot.top + (el.scrollHeight - snapshot.height);
      return;
    }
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

  const filteredCommands = useMemo(
    () => (slashTrigger ? filterCommands(slashTrigger.query) : []),
    [slashTrigger],
  );
  const effectiveSlashHighlight =
    filteredCommands.length > 0
      ? Math.min(slashHighlight, filteredCommands.length - 1)
      : 0;

  const slashCtx: SlashCommandContext = useMemo(
    () => ({
      setModel,
      setMode,
      cancel: () => void cancel(),
      resumeInTerminal: session.agentClaudeSessionId
        ? onResumeInTerminal ?? null
        : null,
      openContext: () => setContextOpen(true),
      openTodos: () => setTodosOpen(true),
      openModel: () => setModelOpen(true),
      openMode: () => setModeOpen(true),
      showHelp: () => {
        setDraft("/");
        setSlashTrigger({ start: 0, query: "" });
        setSlashHighlight(0);
        requestAnimationFrame(() => {
          const el = textareaRef.current;
          if (!el) return;
          el.focus();
          el.setSelectionRange(1, 1);
        });
      },
      isRunning,
      availableModels: availableModelNames,
    }),
    [
      cancel,
      isRunning,
      onResumeInTerminal,
      session.agentClaudeSessionId,
      availableModelNames,
    ],
  );

  function refreshSlashTriggerFromTextarea() {
    const ta = textareaRef.current;
    if (!ta) return;
    const cursor = ta.selectionStart ?? ta.value.length;
    setSlashTrigger(detectSlashTrigger(ta.value, cursor));
  }

  function commitSlashCommand(cmd: SlashCommandSpec) {
    const ta = textareaRef.current;
    if (!ta || !slashTrigger) return;
    const cursor = ta.selectionStart ?? draft.length;
    const before = draft.slice(0, slashTrigger.start);
    const after = draft.slice(cursor);
    // Pure (no-arg) commands run immediately; commands that take an
    // argument insert `/<name> ` and keep the cursor on the argument so
    // the user can finish typing.
    if (cmd.argumentHint) {
      const insert = `/${cmd.name} `;
      const next = before + insert + after;
      setDraft(next);
      setSlashTrigger(null);
      const caret = (before + insert).length;
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(caret, caret);
      });
      return;
    }
    setDraft(before + after);
    setSlashTrigger(null);
    void cmd.execute(slashCtx, "");
  }

  async function handleSend() {
    const trimmed = draft.trim();
    if (!trimmed || busy) return;
    const parsed = parseCommand(trimmed);
    if (parsed) {
      const cmd = findCommand(parsed.name);
      setDraft("");
      setSlashTrigger(null);
      if (cmd) await cmd.execute(slashCtx, parsed.arg);
      return;
    }
    if (isRunning) return;
    setDraft("");
    stickToBottomRef.current = true;
    await send(trimmed, model, mode);
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2">
        <ModelPicker
          value={model}
          onChange={setModel}
          options={availableModels}
          disabled={isRunning}
          open={modelOpen}
          onOpenChange={setModelOpen}
        />
        <ModePicker
          value={mode}
          onChange={setMode}
          disabled={isRunning}
          open={modeOpen}
          onOpenChange={setModeOpen}
        />
        <div className="ml-auto flex items-center gap-2">
          <ContextUsageBadge
            sessionId={session.id}
            isRunning={isRunning}
            tokens={summary.tokens}
            model={summary.model ?? session.agentModel ?? model}
            open={contextOpen}
            onOpenChange={setContextOpen}
          />
          <TodosBadge
            todos={summary.todos}
            open={todosOpen}
            onOpenChange={setTodosOpen}
          />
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
          {loadingMore ? (
            <div className="flex items-center justify-center gap-1.5 py-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              Loading older messages…
            </div>
          ) : hasMore ? (
            <div className="flex items-center justify-center py-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="h-7 gap-1.5 text-xs text-muted-foreground"
              >
                Load older messages
              </Button>
            </div>
          ) : null}
          {initialLoading ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
            </div>
          ) : transcript.length === 0 ? (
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
        <div className="relative flex items-end gap-2">
          <Textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              const cursor = e.target.selectionStart ?? e.target.value.length;
              setSlashTrigger(detectSlashTrigger(e.target.value, cursor));
            }}
            onKeyUp={refreshSlashTriggerFromTextarea}
            onClick={refreshSlashTriggerFromTextarea}
            onBlur={() => {
              // Defer so a click on a picker option still registers before
              // the picker unmounts.
              setTimeout(() => setSlashTrigger(null), 120);
            }}
            onKeyDown={(e) => {
              if (slashTrigger !== null && filteredCommands.length > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSlashHighlight(
                    (effectiveSlashHighlight + 1) % filteredCommands.length,
                  );
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSlashHighlight(
                    (effectiveSlashHighlight - 1 + filteredCommands.length) %
                      filteredCommands.length,
                  );
                  return;
                }
                if (e.key === "Tab") {
                  e.preventDefault();
                  const pick = filteredCommands[effectiveSlashHighlight];
                  if (pick) commitSlashCommand(pick);
                  return;
                }
                if (e.key === "Enter" && !(e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  const pick = filteredCommands[effectiveSlashHighlight];
                  if (pick) commitSlashCommand(pick);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setSlashTrigger(null);
                  return;
                }
              }
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="Message the headless agent…  (⌘/Ctrl+Enter to send · /help)"
            rows={3}
            disabled={busy || (isRunning && !draft.trimStart().startsWith("/"))}
            className="resize-none font-mono text-xs"
          />
          {slashTrigger !== null ? (
            <SlashCommandPicker
              commands={filteredCommands}
              highlighted={effectiveSlashHighlight}
              onHighlight={setSlashHighlight}
              onSelect={commitSlashCommand}
            />
          ) : null}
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

function formatTokens(n: number): string {
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return `${v >= 10 ? Math.round(v) : v.toFixed(1)}M`;
  }
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return `${n}`;
}

function formatBudget(n: number): string {
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return `${v >= 10 || Number.isInteger(v) ? Math.round(v) : v.toFixed(1)}M`;
  }
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return `${n}`;
}

function ContextUsageBadge({
  sessionId,
  isRunning,
  tokens,
  model,
  open,
  onOpenChange,
}: {
  sessionId: string;
  isRunning: boolean;
  tokens: AgentTokenUsage | null;
  model?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  if (!tokens) return null;
  const budget = getModelContextWindow(model);
  const ratio = Math.min(1, tokens.contextTokens / budget);
  const pct = Math.round(ratio * 100);
  const variant: React.ComponentProps<typeof Badge>["variant"] =
    ratio >= 0.9 ? "destructive" : ratio >= 0.7 ? "warning" : "muted";

  const label = (
    <>
      <Cpu className="size-3" />
      <span>
        {formatTokens(tokens.contextTokens)}/{formatBudget(budget)}
      </span>
      <span className="opacity-70">({pct}%)</span>
    </>
  );

  // Live SDK breakdown is only available while the agent run is in
  // flight. When stopped, fall back to the lightweight tooltip
  // showing the event-derived totals.
  if (!isRunning) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge
            variant={variant}
            className="h-7 cursor-default gap-1.5 px-2 font-mono text-[11px]"
          >
            {label}
          </Badge>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="font-mono text-[11px]">
          <div className="space-y-0.5">
            <div>Context window: {formatBudget(budget)} tokens</div>
            <div className="opacity-80">
              Input: {tokens.inputTokens.toLocaleString()}
            </div>
            <div className="opacity-80">
              Cache read: {tokens.cacheReadInputTokens.toLocaleString()}
            </div>
            <div className="opacity-80">
              Cache write: {tokens.cacheCreationInputTokens.toLocaleString()}
            </div>
            <div className="opacity-80">
              Output: {tokens.outputTokens.toLocaleString()}
            </div>
            <div className="pt-1 opacity-60">
              Full /context breakdown is only available while running.
            </div>
          </div>
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <ContextUsageDropdown
      sessionId={sessionId}
      variant={variant}
      label={label}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

function ContextUsageDropdown({
  sessionId,
  variant,
  label,
  open,
  onOpenChange,
}: {
  sessionId: string;
  variant: React.ComponentProps<typeof Badge>["variant"];
  label: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { status, data, error, refetch } = useAgentContextUsage(sessionId);

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) void refetch();
        onOpenChange?.(nextOpen);
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          title="Show /context breakdown"
        >
          <Badge
            variant={variant}
            className="h-7 gap-1.5 px-2 font-mono text-[11px]"
          >
            {label}
            <ChevronDown className="size-3 opacity-60" />
          </Badge>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-[70vh] w-[420px] overflow-y-auto p-2"
      >
        <DropdownMenuLabel className="flex items-center justify-between px-1 pb-1.5">
          <span>Context breakdown</span>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              void refetch();
            }}
            className="cursor-pointer text-[10px] opacity-60 hover:opacity-100"
            title="Refresh"
          >
            refresh
          </button>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="mt-1.5 px-1 font-mono text-[11px]">
          {status === "loading" && (
            <div className="py-2 opacity-60">Loading…</div>
          )}
          {status === "error" && (
            <div className="py-2 text-destructive">{error}</div>
          )}
          {status === "stopped" && (
            <div className="py-2 opacity-60">
              No live agent — start a turn to see the breakdown.
            </div>
          )}
          {status === "live" && data && <ContextUsageDetails data={data} />}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ContextUsageDetails({
  data,
}: {
  data: import("@anthropic-ai/claude-agent-sdk").SDKControlGetContextUsageResponse;
}) {
  const total = data.totalTokens;
  const max = data.maxTokens;
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="flex items-baseline justify-between">
          <span>
            {formatTokens(total)} / {formatBudget(max)} tokens
          </span>
          <span className="opacity-70">{Math.round(data.percentage)}%</span>
        </div>
        <div className="flex h-2 w-full overflow-hidden rounded bg-muted">
          {data.categories.map((c, i) => {
            const pct = (c.tokens / max) * 100;
            if (pct <= 0) return null;
            return (
              <div
                key={`${c.name}-${i}`}
                style={{ width: `${pct}%`, background: c.color }}
                title={`${c.name}: ${c.tokens.toLocaleString()}`}
              />
            );
          })}
        </div>
        <ul className="space-y-0.5 pt-1">
          {data.categories.map((c, i) => (
            <li
              key={`${c.name}-${i}`}
              className="flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-1.5 truncate">
                <span
                  className="inline-block size-2 shrink-0 rounded-sm"
                  style={{ background: c.color }}
                />
                <span className="truncate">{c.name}</span>
                {c.isDeferred ? (
                  <span className="opacity-50">(deferred)</span>
                ) : null}
              </span>
              <span className="opacity-80">{c.tokens.toLocaleString()}</span>
            </li>
          ))}
        </ul>
      </div>

      {data.mcpTools.length > 0 && (
        <CategoryTable
          title="MCP tools"
          rows={data.mcpTools.map((t) => ({
            label: `${t.serverName} · ${t.name}`,
            tokens: t.tokens,
            dim: t.isLoaded === false,
          }))}
        />
      )}

      {data.memoryFiles.length > 0 && (
        <CategoryTable
          title="Memory files"
          rows={data.memoryFiles.map((f) => ({
            label: f.path,
            tokens: f.tokens,
            hint: f.type,
          }))}
        />
      )}

      {data.messageBreakdown ? (
        <div className="space-y-1">
          <div className="opacity-70">Messages</div>
          <ul className="space-y-0.5">
            <MessageRow label="User" n={data.messageBreakdown.userMessageTokens} />
            <MessageRow
              label="Assistant"
              n={data.messageBreakdown.assistantMessageTokens}
            />
            <MessageRow label="Tool calls" n={data.messageBreakdown.toolCallTokens} />
            <MessageRow
              label="Tool results"
              n={data.messageBreakdown.toolResultTokens}
            />
            <MessageRow
              label="Attachments"
              n={data.messageBreakdown.attachmentTokens}
            />
          </ul>
        </div>
      ) : null}

      <div className="border-t pt-1.5 opacity-70">
        <div>Model: {data.model}</div>
        {data.isAutoCompactEnabled && data.autoCompactThreshold ? (
          <div>
            Auto-compact at {formatTokens(data.autoCompactThreshold)} tokens
          </div>
        ) : null}
      </div>
    </div>
  );
}

function CategoryTable({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; tokens: number; hint?: string; dim?: boolean }[];
}) {
  return (
    <div className="space-y-1">
      <div className="opacity-70">{title}</div>
      <ul className="space-y-0.5">
        {rows.map((row, i) => (
          <li
            key={`${row.label}-${i}`}
            className={cn(
              "flex items-center justify-between gap-2",
              row.dim && "opacity-50",
            )}
          >
            <span className="truncate" title={row.label}>
              {row.label}
              {row.hint ? (
                <span className="ml-1 opacity-50">({row.hint})</span>
              ) : null}
            </span>
            <span className="opacity-80">{row.tokens.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MessageRow({ label, n }: { label: string; n: number }) {
  if (!n) return null;
  return (
    <li className="flex items-center justify-between gap-2">
      <span className="opacity-80">{label}</span>
      <span className="opacity-80">{n.toLocaleString()}</span>
    </li>
  );
}

function TodosBadge({
  todos,
  open,
  onOpenChange,
}: {
  todos: AgentTodoItem[] | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  if (!todos || todos.length === 0) return null;
  const total = todos.length;
  const done = todos.filter((t) => t.status === "completed").length;
  const inProgress = todos.find((t) => t.status === "in_progress");
  const allDone = done === total;
  const variant: React.ComponentProps<typeof Badge>["variant"] = allDone
    ? "success"
    : "info";
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          title={
            inProgress
              ? `In progress: ${inProgress.activeForm || inProgress.content}`
              : `${done}/${total} todos done`
          }
        >
          <Badge variant={variant} className="h-7 gap-1.5 px-2 text-[11px]">
            <ListTodo className="size-3" />
            <span>
              {done}/{total} todos
            </span>
            <ChevronDown className="size-3 opacity-60" />
          </Badge>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-[420px] p-2">
        <DropdownMenuLabel className="px-1 pb-1.5">
          Tasks ({done}/{total} done)
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <ul className="mt-1.5 space-y-1 px-1">
          {todos.map((t, i) => {
            const text =
              t.status === "in_progress" && t.activeForm
                ? t.activeForm
                : t.content || t.activeForm || "(unnamed)";
            return (
              <li
                key={i}
                className={cn(
                  "flex items-start gap-2 text-xs leading-snug",
                  t.status === "completed" &&
                    "text-muted-foreground line-through",
                  t.status === "in_progress" && "font-medium text-foreground",
                )}
              >
                <span className="mt-0.5 w-3 shrink-0 text-center">
                  {t.status === "completed"
                    ? "☑"
                    : t.status === "in_progress"
                      ? "▸"
                      : "☐"}
                </span>
                <span className="flex-1 break-words">{text}</span>
              </li>
            );
          })}
        </ul>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ModelPicker({
  value,
  onChange,
  options,
  disabled,
  open,
  onOpenChange,
}: {
  value: AgentModel;
  onChange: (v: AgentModel) => void;
  options: ProviderModelDTO[];
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const current = options.find((m) => m.name === value);
  const label = current?.displayName ?? value ?? "Model";
  const hasOptions = options.length > 0;
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || !hasOptions}
          className="h-7 gap-1.5 px-2 text-xs"
        >
          <span className="text-muted-foreground">Model:</span>
          <span>{label}</span>
          <ChevronDown className="size-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Model</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {options.map((m) => (
          <DropdownMenuItem key={m.id} onSelect={() => onChange(m.name)}>
            <div className="flex flex-col">
              <span>{m.displayName}</span>
              <span className="text-xs text-muted-foreground">
                {m.contextWindow.toLocaleString()} tokens
              </span>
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
  open,
  onOpenChange,
}: {
  value: AgentMode;
  onChange: (v: AgentMode) => void;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const current = MODES.find((m) => m.value === value) ?? MODES[2];
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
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
