"use client";

import {
  AlertCircle,
  Bot,
  CheckCircle2,
  CircleDot,
  User,
  XCircle,
} from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { TranscriptItem } from "@/lib/sessions/agent-mapper";

import { ToolCallCard } from "./tool-call";

export function TranscriptRow({ item }: { item: TranscriptItem }) {
  switch (item.kind) {
    case "system":
      return <SystemRow item={item} />;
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
    case "tool_call":
      return <ToolCallCard item={item} />;
    case "tool_result_orphan":
      return (
        <div
          className={cn(
            "ml-8 rounded-md border px-3 py-2 text-xs",
            item.isError
              ? "border-destructive/40 bg-destructive/10"
              : "border-border/60 bg-muted/10",
          )}
        >
          <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {item.isError ? "Tool error" : "Tool result"} (orphan)
          </div>
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-muted-foreground">
            {item.content}
          </pre>
        </div>
      );
    case "result":
      return <ResultRow item={item} />;
    case "error":
      return (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span className="whitespace-pre-wrap break-words">{item.message}</span>
        </div>
      );
  }
}

function SystemRow({
  item,
}: {
  item: Extract<TranscriptItem, { kind: "system" }>;
}) {
  const parts: string[] = [];
  if (item.model) parts.push(item.model);
  if (item.cwd) parts.push(item.cwd);
  return (
    <div className="flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
      <CircleDot className="size-3 shrink-0" />
      <span className="font-medium">Session started</span>
      {parts.length > 0 ? (
        <span className="truncate font-mono opacity-80">
          · {parts.join(" · ")}
        </span>
      ) : null}
    </div>
  );
}

function ResultRow({
  item,
}: {
  item: Extract<TranscriptItem, { kind: "result" }>;
}) {
  const Icon = item.isError ? XCircle : CheckCircle2;
  return (
    <div
      className={cn(
        "rounded-md border px-3 py-2 text-xs",
        item.isError
          ? "border-destructive/40 bg-destructive/5 text-destructive"
          : "border-[color:var(--success)]/30 bg-[color:var(--success)]/5",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-1.5 font-medium">
          <Icon
            className={cn(
              "size-3.5",
              item.isError
                ? "text-destructive"
                : "text-[color:var(--success)]",
            )}
          />
          Run {item.subtype.replace(/_/g, " ")}
        </span>
        <Stat label="duration" value={formatDuration(item.durationMs)} />
        <Stat label="cost" value={formatCost(item.totalCostUsd)} />
        <Stat
          label="turns"
          value={typeof item.numTurns === "number" ? `${item.numTurns}` : null}
        />
      </div>
      {item.text ? (
        <div className="mt-1.5 whitespace-pre-wrap break-words text-foreground">
          {item.text}
        </div>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <span className="text-muted-foreground">
      <span className="opacity-70">{label}: </span>
      <span className="font-mono text-foreground/80">{value}</span>
    </span>
  );
}

function formatDuration(ms?: number): string | null {
  if (typeof ms !== "number") return null;
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return `${m}m ${s}s`;
}

function formatCost(usd?: number): string | null {
  if (typeof usd !== "number") return null;
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}

function Bubble({
  role,
  children,
}: {
  role: "user" | "assistant";
  children: ReactNode;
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
