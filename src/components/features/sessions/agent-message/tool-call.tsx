"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  FileEdit,
  FileSearch,
  FileText,
  FilesIcon,
  Globe,
  Loader2,
  Package,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { TranscriptItem } from "@/lib/sessions/agent-mapper";

import { InlineDiff } from "./diff";

type ToolCall = Extract<TranscriptItem, { kind: "tool_call" }>;
type Input = Record<string, unknown>;

function asInput(v: unknown): Input {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Input) : {};
}

function asStr(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function shortPath(p: string): string {
  if (!p) return "";
  // Strip leading repo prefix to keep summaries short
  const parts = p.split("/");
  if (parts.length <= 3) return p;
  return parts.slice(-3).join("/");
}

type Renderer = {
  icon: ReactNode;
  summary: ReactNode;
  body?: (expanded: boolean) => ReactNode;
  defaultOpen?: boolean;
};

function genericBody(input: unknown, result?: ToolCall["result"]): ReactNode {
  return (
    <>
      {input != null ? (
        <Section label="Input">
          <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-muted/40 px-2 py-1.5 font-mono text-[11px] text-foreground/80">
            {formatJson(input)}
          </pre>
        </Section>
      ) : null}
      {result ? (
        <Section label={result.isError ? "Error" : "Result"}>
          <pre
            className={cn(
              "max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md px-2 py-1.5 font-mono text-[11px]",
              result.isError
                ? "bg-destructive/10 text-destructive"
                : "bg-muted/40 text-foreground/80",
            )}
          >
            {result.content || "(empty)"}
          </pre>
        </Section>
      ) : null}
    </>
  );
}

function formatJson(v: unknown): string {
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

function getRenderer(call: ToolCall): Renderer {
  const name = call.name;
  const input = asInput(call.input);
  const result = call.result;

  switch (name) {
    case "Bash": {
      const command = asStr(input.command);
      const description = asStr(input.description);
      return {
        icon: <Terminal className="size-3.5" />,
        summary: (
          <span className="font-mono text-foreground">
            {command || description || "shell command"}
          </span>
        ),
        body: () => (
          <>
            {description ? (
              <Section label="Description">
                <p className="text-xs text-muted-foreground">{description}</p>
              </Section>
            ) : null}
            <Section label="Command">
              <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-foreground/95 px-2 py-1.5 font-mono text-[11px] text-background">
                <span className="opacity-60">$ </span>
                {command}
              </pre>
            </Section>
            {result ? (
              <Section label={result.isError ? "Error" : "Output"}>
                <pre
                  className={cn(
                    "max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md px-2 py-1.5 font-mono text-[11px]",
                    result.isError
                      ? "bg-destructive/10 text-destructive"
                      : "bg-foreground/95 text-background",
                  )}
                >
                  {result.content || "(no output)"}
                </pre>
              </Section>
            ) : null}
          </>
        ),
      };
    }

    case "Read": {
      const filePath = asStr(input.file_path);
      const offset = input.offset;
      const limit = input.limit;
      const range =
        typeof offset === "number" || typeof limit === "number"
          ? ` (${typeof offset === "number" ? `from ${offset}` : "from start"}${
              typeof limit === "number" ? `, ${limit} lines` : ""
            })`
          : "";
      return {
        icon: <FileText className="size-3.5" />,
        summary: (
          <span className="font-mono text-foreground">
            {shortPath(filePath) || "file"}
            {range ? (
              <span className="text-muted-foreground">{range}</span>
            ) : null}
          </span>
        ),
        body: () => (
          <>
            <Section label="Path">
              <p className="font-mono text-xs text-foreground/80">{filePath}</p>
            </Section>
            {result ? (
              <Section label={result.isError ? "Error" : "Contents"}>
                <pre
                  className={cn(
                    "max-h-80 overflow-auto whitespace-pre rounded-md px-2 py-1.5 font-mono text-[11px]",
                    result.isError
                      ? "bg-destructive/10 text-destructive"
                      : "bg-muted/40 text-foreground/80",
                  )}
                >
                  {result.content || "(empty)"}
                </pre>
              </Section>
            ) : null}
          </>
        ),
      };
    }

    case "Edit": {
      const filePath = asStr(input.file_path);
      const oldString = asStr(input.old_string);
      const newString = asStr(input.new_string);
      return {
        icon: <FileEdit className="size-3.5" />,
        summary: (
          <span className="font-mono text-foreground">
            {shortPath(filePath) || "file"}
          </span>
        ),
        body: () => (
          <>
            <Section label="Path">
              <p className="font-mono text-xs text-foreground/80">{filePath}</p>
            </Section>
            <Section label="Diff">
              <InlineDiff oldString={oldString} newString={newString} />
            </Section>
            {result?.isError ? (
              <Section label="Error">
                <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-md bg-destructive/10 px-2 py-1.5 font-mono text-[11px] text-destructive">
                  {result.content}
                </pre>
              </Section>
            ) : null}
          </>
        ),
      };
    }

    case "Write": {
      const filePath = asStr(input.file_path);
      const content = asStr(input.content);
      const lines = content ? content.split("\n").length : 0;
      return {
        icon: <FileEdit className="size-3.5" />,
        summary: (
          <span className="font-mono text-foreground">
            {shortPath(filePath) || "file"}
            {lines > 0 ? (
              <span className="text-muted-foreground"> · {lines} lines</span>
            ) : null}
          </span>
        ),
        body: () => (
          <>
            <Section label="Path">
              <p className="font-mono text-xs text-foreground/80">{filePath}</p>
            </Section>
            <Section label="Contents">
              <pre className="max-h-80 overflow-auto whitespace-pre rounded-md bg-[color:var(--success)]/10 px-2 py-1.5 font-mono text-[11px] text-foreground/90">
                {content}
              </pre>
            </Section>
            {result?.isError ? (
              <Section label="Error">
                <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-md bg-destructive/10 px-2 py-1.5 font-mono text-[11px] text-destructive">
                  {result.content}
                </pre>
              </Section>
            ) : null}
          </>
        ),
      };
    }

    case "Grep": {
      const pattern = asStr(input.pattern);
      const path = asStr(input.path);
      const glob = asStr(input.glob);
      const where = path || glob || ".";
      return {
        icon: <Search className="size-3.5" />,
        summary: (
          <span className="text-foreground">
            <span className="font-mono">&quot;{pattern}&quot;</span>
            <span className="text-muted-foreground"> in {shortPath(where)}</span>
          </span>
        ),
        body: () => genericBody(input, result),
      };
    }

    case "Glob": {
      const pattern = asStr(input.pattern);
      return {
        icon: <FileSearch className="size-3.5" />,
        summary: (
          <span className="font-mono text-foreground">{pattern}</span>
        ),
        body: () => genericBody(input, result),
      };
    }

    case "TodoWrite": {
      const todos = Array.isArray(input.todos)
        ? (input.todos as Array<Record<string, unknown>>)
        : [];
      const total = todos.length;
      const done = todos.filter((t) => t.status === "completed").length;
      return {
        icon: <CheckCircle2 className="size-3.5" />,
        summary: (
          <span className="text-foreground">
            Updated todos
            <span className="text-muted-foreground">
              {" "}
              · {done}/{total} done
            </span>
          </span>
        ),
        body: () => (
          <Section label="Todos">
            <ul className="space-y-1">
              {todos.map((t, i) => {
                const status = asStr(t.status);
                const content =
                  asStr(t.activeForm) || asStr(t.content) || "(unnamed)";
                return (
                  <li
                    key={i}
                    className={cn(
                      "flex items-start gap-2 text-xs",
                      status === "completed" &&
                        "text-muted-foreground line-through",
                    )}
                  >
                    <span className="mt-0.5">
                      {status === "completed"
                        ? "☑"
                        : status === "in_progress"
                          ? "▸"
                          : "☐"}
                    </span>
                    <span className="flex-1">{content}</span>
                  </li>
                );
              })}
            </ul>
          </Section>
        ),
      };
    }

    case "WebFetch":
    case "WebSearch": {
      const url = asStr(input.url);
      const query = asStr(input.query) || asStr(input.prompt);
      return {
        icon: <Globe className="size-3.5" />,
        summary: (
          <span className="font-mono text-foreground">
            {url || query || name}
          </span>
        ),
        body: () => genericBody(input, result),
      };
    }

    case "Task": {
      const description = asStr(input.description);
      const subagent = asStr(input.subagent_type);
      return {
        icon: <Package className="size-3.5" />,
        summary: (
          <span className="text-foreground">
            {description || "subagent"}
            {subagent ? (
              <span className="text-muted-foreground"> · {subagent}</span>
            ) : null}
          </span>
        ),
        body: () => genericBody(input, result),
      };
    }

    default: {
      // Read / Glob and other read-style listings
      if (name === "LS" || name === "ListFiles") {
        const p = asStr(input.path);
        return {
          icon: <FilesIcon className="size-3.5" />,
          summary: (
            <span className="font-mono text-foreground">
              {shortPath(p) || "."}
            </span>
          ),
          body: () => genericBody(input, result),
        };
      }
      return {
        icon: <Wrench className="size-3.5" />,
        summary: <span className="font-mono text-foreground">{name}</span>,
        body: () => genericBody(input, result),
      };
    }
  }
}

export function ToolCallCard({ item }: { item: ToolCall }) {
  const r = getRenderer(item);
  const errored = item.result?.isError === true;
  const pending = !item.result;
  const [open, setOpen] = useState(errored || r.defaultOpen || false);
  const hasBody = !!r.body;

  return (
    <div
      className={cn(
        "ml-8 rounded-md border text-xs transition-colors",
        errored
          ? "border-destructive/40 bg-destructive/5"
          : "border-border/60 bg-muted/20 hover:bg-muted/30",
      )}
    >
      <button
        type="button"
        onClick={() => hasBody && setOpen((v) => !v)}
        disabled={!hasBody}
        className={cn(
          "flex w-full items-center gap-2 px-2.5 py-1.5 text-left",
          hasBody && "cursor-pointer",
        )}
      >
        <ChevronRight
          className={cn(
            "size-3 shrink-0 text-muted-foreground transition-transform",
            !hasBody && "invisible",
            open && "rotate-90",
          )}
        />
        <span
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground",
            errored && "text-destructive",
          )}
        >
          {r.icon}
        </span>
        <span className="font-medium text-foreground">{item.name}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {r.summary}
        </span>
        <ToolStatus pending={pending} errored={errored} />
      </button>
      {open && hasBody ? (
        <div className="space-y-2 border-t border-border/60 p-2.5 pt-2">
          {r.body!(open)}
        </div>
      ) : null}
    </div>
  );
}

function ToolStatus({
  pending,
  errored,
}: {
  pending: boolean;
  errored: boolean;
}) {
  if (pending) {
    return (
      <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" />
    );
  }
  if (errored) {
    return <AlertTriangle className="size-3 shrink-0 text-destructive" />;
  }
  return (
    <CheckCircle2 className="size-3 shrink-0 text-[color:var(--success)]" />
  );
}

function Section({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      {children}
    </div>
  );
}
