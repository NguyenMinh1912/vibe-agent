"use client";

import { Check, MessageSquareReply } from "lucide-react";
import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type QuestionOption = {
  label: string;
  description?: string | null;
};

type Question = {
  question: string;
  header: string;
  multiSelect: boolean;
  options: QuestionOption[];
};

type Parsed = { questions: Question[] };

// Defensive parse: data is stored as text + filled by an MCP tool, so we
// can't assume well-formedness. Anything off-shape falls back to the
// plain markdown content via `null`.
function parseQuestionData(raw: string | null): Parsed | null {
  if (!raw) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const questions = (obj as { questions?: unknown }).questions;
  if (!Array.isArray(questions) || questions.length === 0) return null;
  const out: Question[] = [];
  for (const q of questions) {
    if (!q || typeof q !== "object") return null;
    const rec = q as Record<string, unknown>;
    if (
      typeof rec.question !== "string" ||
      typeof rec.header !== "string" ||
      typeof rec.multiSelect !== "boolean" ||
      !Array.isArray(rec.options)
    ) {
      return null;
    }
    const opts: QuestionOption[] = [];
    for (const opt of rec.options) {
      if (!opt || typeof opt !== "object") return null;
      const o = opt as Record<string, unknown>;
      if (typeof o.label !== "string") return null;
      opts.push({
        label: o.label,
        description:
          typeof o.description === "string" ? o.description : null,
      });
    }
    out.push({
      question: rec.question,
      header: rec.header,
      multiSelect: rec.multiSelect,
      options: opts,
    });
  }
  return { questions: out };
}

function formatAnswer(
  questions: Question[],
  selections: (string[] | null)[],
  notes: string,
): string {
  const lines: string[] = [];
  questions.forEach((q, i) => {
    const sel = selections[i] ?? [];
    const value = sel.length > 0 ? sel.join(", ") : "_no selection_";
    lines.push(`**${q.header}** — ${q.question}\n${value}`);
  });
  const body = lines.join("\n\n");
  const trimmedNotes = notes.trim();
  return trimmedNotes ? `${body}\n\n${trimmedNotes}` : body;
}

type Props = {
  data: string | null;
  // Markdown fallback used when `data` can't be parsed.
  fallback: React.ReactNode;
  // Existing user reply to this question, if any. Locks the picker and
  // shows what was answered.
  existingReply?: { id: string; content: string; createdAt: string } | null;
  // Whether the linked agent session is currently running. We disable
  // submission in that case because the API rejects replies-to-agent
  // while the run hasn't finished yet.
  disabled?: boolean;
  busy?: boolean;
  onSubmit: (content: string) => Promise<boolean>;
};

export function AgentQuestionComment({
  data,
  fallback,
  existingReply,
  disabled,
  busy,
  onSubmit,
}: Props) {
  const parsed = useMemo(() => parseQuestionData(data), [data]);
  const [selections, setSelections] = useState<(string[] | null)[]>(() =>
    parsed ? parsed.questions.map(() => []) : [],
  );
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!parsed) return <>{fallback}</>;

  const locked = Boolean(existingReply);
  const hasAnySelection = selections.some((s) => s && s.length > 0);
  const canSubmit =
    !locked && !disabled && !submitting && (hasAnySelection || notes.trim().length > 0);

  function toggle(qIdx: number, option: string) {
    setSelections((prev) => {
      const next = prev.slice();
      const cur = next[qIdx] ?? [];
      const q = parsed!.questions[qIdx];
      if (!q) return prev;
      if (q.multiSelect) {
        next[qIdx] = cur.includes(option)
          ? cur.filter((o) => o !== option)
          : [...cur, option];
      } else {
        next[qIdx] = cur.includes(option) ? [] : [option];
      }
      return next;
    });
  }

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const ok = await onSubmit(formatAnswer(parsed!.questions, selections, notes));
      if (ok) setNotes("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
      {parsed.questions.map((q, qIdx) => {
        const sel = selections[qIdx] ?? [];
        return (
          <div key={qIdx} className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <Badge variant="info" className="h-5 px-1.5 text-[10px]">
                {q.header}
              </Badge>
              <span className="text-sm font-medium">{q.question}</span>
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                {q.multiSelect ? "Select one or more" : "Select one"}
              </span>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {q.options.map((opt) => {
                const active = sel.includes(opt.label);
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => toggle(qIdx, opt.label)}
                    disabled={locked || disabled}
                    className={cn(
                      "group flex items-start gap-2 rounded-md border px-2.5 py-2 text-left text-sm transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-primary bg-primary/5"
                        : "border-border hover:bg-muted",
                      (locked || disabled) && "cursor-not-allowed opacity-70",
                    )}
                    aria-pressed={active}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                        q.multiSelect ? "rounded-sm" : "rounded-full",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border",
                      )}
                      aria-hidden
                    >
                      {active ? <Check className="size-3" /> : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{opt.label}</span>
                      {opt.description ? (
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {opt.description}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      {locked && existingReply ? (
        <div className="flex items-start gap-2 rounded-md border border-border bg-background px-2.5 py-2 text-xs">
          <MessageSquareReply className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-foreground">Answered</p>
            <p className="whitespace-pre-wrap text-muted-foreground">
              {existingReply.content}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional: add context for the agent…"
            rows={2}
            disabled={locked || disabled || submitting}
          />
          <div className="flex items-center justify-end gap-2">
            {disabled ? (
              <span className="text-xs text-muted-foreground">
                Agent is still running — answer once it finishes.
              </span>
            ) : null}
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSubmit()}
              disabled={!canSubmit || busy}
            >
              {submitting ? "Sending…" : "Submit answer"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
