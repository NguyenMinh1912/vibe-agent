"use client";

import { GitBranch, Wifi, WifiOff } from "lucide-react";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  getModelContextWindow,
  type AgentTokenUsage,
} from "@/lib/sessions/agent-mapper";
import { cn } from "@/lib/utils";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { AGENT_STATUS_META } from "./agent-status-meta";
import { useSessionStatus } from "./use-session-status";

const MODE_LABELS: Record<string, string> = {
  plan: "plan",
  "auto-edit": "auto-edit",
  ask: "ask",
};

// "claude-opus-4-7-20251231" → "opus-4-7"; leaves unknown shapes untouched.
function shortModel(model: string): string {
  return model.replace(/^claude-/, "").replace(/-\d{8}$/, "");
}

function formatTokens(n: number): string {
  if (n < 1000) return `${n}`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

function ContextSegment({
  tokens,
  model,
}: {
  tokens: AgentTokenUsage;
  model?: string;
}) {
  const window = getModelContextWindow(model);
  const pct = Math.min(100, Math.round((tokens.contextTokens / window) * 100));
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="flex items-center gap-1 tabular-nums">
          <span className="text-muted-foreground">ctx</span>
          <span
            className={cn(
              pct >= 90
                ? "text-destructive"
                : pct >= 70
                  ? "text-amber-500"
                  : "text-foreground",
            )}
          >
            {pct}%
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="font-mono text-xs">
        <div className="space-y-0.5">
          <div>
            context {formatTokens(tokens.contextTokens)} /{" "}
            {formatTokens(window)}
          </div>
          <div className="text-muted-foreground">
            in {formatTokens(tokens.inputTokens)} · out{" "}
            {formatTokens(tokens.outputTokens)} · cache{" "}
            {formatTokens(
              tokens.cacheReadInputTokens + tokens.cacheCreationInputTokens,
            )}
          </div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

// Slim status bar pinned at the bottom of the session pane. Surfaces the
// live state of the session at a glance — run status, current task, model,
// mode/runtime, branch and context-window pressure — so the user doesn't
// have to read the terminal scrollback or type `/status`.
export function SessionStatusLine({ session }: { session: SessionDTO }) {
  const { summary, connected } = useSessionStatus(session.id);
  const isAgent = session.kind === "agent";

  const statusMeta = AGENT_STATUS_META[session.agentRunStatus];
  const StatusIcon = statusMeta.Icon;
  const showTask =
    session.agentRunStatus === "running" && Boolean(session.currentTask);

  const model = session.agentModel ?? summary.model ?? null;
  const mode = session.agentMode ? MODE_LABELS[session.agentMode] : null;

  return (
    <TooltipProvider delayDuration={300}>
      <div
        className="flex h-7 shrink-0 items-center gap-3 overflow-x-auto border-t border-border/60 bg-muted/30 px-2 font-mono text-[11px] text-muted-foreground sm:px-3"
        role="status"
        aria-label="Session status"
      >
        {isAgent ? (
          <span
            className={cn("flex shrink-0 items-center gap-1", statusMeta.className)}
            title={statusMeta.label}
          >
            <StatusIcon
              className={cn("size-3.5", statusMeta.spin && "animate-spin")}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">
              {statusMeta.label.replace("Agent ", "")}
            </span>
          </span>
        ) : null}

        {showTask ? (
          <span className="min-w-0 flex-1 truncate text-foreground">
            {session.currentTask}
          </span>
        ) : (
          <span className="min-w-0 flex-1" />
        )}

        {model ? (
          <span className="hidden shrink-0 text-foreground sm:inline">
            {shortModel(model)}
          </span>
        ) : null}

        {isAgent && mode ? (
          <span className="hidden shrink-0 sm:inline">{mode}</span>
        ) : null}

        {isAgent ? (
          <span className="hidden shrink-0 rounded border border-border bg-background px-1 uppercase sm:inline">
            {session.agentRuntime}
          </span>
        ) : null}

        {session.branchName ? (
          <span
            className="hidden min-w-0 shrink items-center gap-1 sm:flex"
            title={session.branchName}
          >
            <GitBranch className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{session.branchName}</span>
          </span>
        ) : null}

        {isAgent && summary.tokens ? (
          <ContextSegment tokens={summary.tokens} model={model ?? undefined} />
        ) : null}

        {isAgent ? (
          <span
            className="flex shrink-0 items-center"
            title={connected ? "Live" : "Disconnected"}
          >
            {connected ? (
              <Wifi className="size-3 text-emerald-500" aria-hidden="true" />
            ) : (
              <WifiOff className="size-3 text-muted-foreground" aria-hidden="true" />
            )}
            <span className="sr-only">
              {connected ? "Live" : "Disconnected"}
            </span>
          </span>
        ) : null}
      </div>
    </TooltipProvider>
  );
}
