"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { listAgentsRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { AgentDTO } from "@/lib/validations/agent-schema";

import { MentionPicker } from "./mention-picker";

type Props = {
  initialValue?: string;
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  rows?: number;
  busy?: boolean;
  // Tight layout for places like the stream card's bottom-pinned bar,
  // where vertical room is at a premium. Hides the keyboard-hint line
  // and shrinks the textarea (VIBE-292).
  compact?: boolean;
  onSubmit: (content: string) => Promise<boolean | void> | boolean | void;
  onCancel?: () => void;
  className?: string;
};

// A `@<query>` token that ends at the cursor counts as an active mention.
// Must be at start-of-string or follow whitespace so we don't fire on
// email addresses.
const MENTION_PROBE = /(?:^|\s)@([\w.-]*)$/;

type MentionState = {
  // Index in the draft of the `@`. We replace from here through the cursor.
  start: number;
  query: string;
};

function detectMention(value: string, cursor: number): MentionState | null {
  const before = value.slice(0, cursor);
  const m = MENTION_PROBE.exec(before);
  if (!m) return null;
  const query = m[1] ?? "";
  // Position of the `@` itself.
  const start = before.length - query.length - 1;
  return { start, query };
}

export function CommentForm({
  initialValue = "",
  placeholder = "Write a comment… mention an agent with @name",
  submitLabel = "Comment",
  autoFocus = false,
  rows,
  busy = false,
  compact = false,
  onSubmit,
  onCancel,
  className,
}: Props) {
  const effectiveRows = rows ?? (compact ? 1 : 3);
  const [draft, setDraft] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [mention, setMention] = useState<MentionState | null>(null);
  const [agents, setAgents] = useState<AgentDTO[] | null>(null);
  const [highlighted, setHighlighted] = useState(0);

  // Lazy-fetch agents the first time the user opens a mention. Cached for
  // the lifetime of the form; agent lists are small and rarely change
  // mid-session.
  useEffect(() => {
    if (mention === null || agents !== null) return;
    let cancelled = false;
    listAgentsRequest({ pageSize: 100 })
      .then((items) => {
        if (!cancelled) setAgents(items);
      })
      .catch(() => {
        if (!cancelled) setAgents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [mention, agents]);

  const filtered = useMemo(() => {
    if (!mention || !agents) return [];
    const q = mention.query.toLowerCase();
    if (!q) return agents;
    // Prefix matches first, then substring matches; preserves agent order
    // within each bucket so the listing stays stable.
    const prefix: AgentDTO[] = [];
    const rest: AgentDTO[] = [];
    for (const a of agents) {
      const name = a.name.toLowerCase();
      if (name.startsWith(q)) prefix.push(a);
      else if (name.includes(q)) rest.push(a);
    }
    return [...prefix, ...rest];
  }, [mention, agents]);

  // Filtered list can shrink below the current highlight (e.g. user typed
  // more letters into the query). Clamp on render rather than chasing it
  // with another effect.
  const effectiveHighlight =
    filtered.length > 0 ? Math.min(highlighted, filtered.length - 1) : 0;

  function refreshMentionFromTextarea() {
    const ta = textareaRef.current;
    if (!ta) return;
    const cursor = ta.selectionStart ?? ta.value.length;
    setMention(detectMention(ta.value, cursor));
  }

  function commitMention(agent: AgentDTO) {
    const ta = textareaRef.current;
    if (!ta || !mention) return;
    const cursor = ta.selectionStart ?? draft.length;
    const before = draft.slice(0, mention.start);
    const after = draft.slice(cursor);
    // Mention handles can't contain spaces (regex requires `[\w.-]+`), so
    // an agent whose name has a space would round-trip oddly. Fall back to
    // collapsing whitespace to a dash for now.
    const handle = agent.name.replace(/\s+/g, "-");
    const insert = `@${handle} `;
    const next = before + insert + after;
    setDraft(next);
    setMention(null);
    const caret = (before + insert).length;
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  }

  async function commit() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setSubmitting(true);
    const ok = await onSubmit(trimmed);
    setSubmitting(false);
    if (ok !== false) {
      setDraft(initialValue);
      setMention(null);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Mention popup intercepts navigation/commit keys when active and
    // there's at least one candidate to pick.
    if (mention !== null && filtered.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlighted((effectiveHighlight + 1) % filtered.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlighted(
          (effectiveHighlight - 1 + filtered.length) % filtered.length,
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const pick = filtered[effectiveHighlight];
        if (pick) commitMention(pick);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMention(null);
        return;
      }
    }

    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape" && onCancel) {
      e.preventDefault();
      onCancel();
    }
  }

  const disabled = submitting || busy;
  const showPicker = mention !== null && !disabled;

  return (
    <div className={cn("space-y-2", className)}>
      <div className="relative">
        <Textarea
          ref={textareaRef}
          value={draft}
          autoFocus={autoFocus}
          disabled={disabled}
          onChange={(e) => {
            setDraft(e.target.value);
            const cursor = e.target.selectionStart ?? e.target.value.length;
            setMention(detectMention(e.target.value, cursor));
          }}
          onKeyUp={refreshMentionFromTextarea}
          onClick={refreshMentionFromTextarea}
          onBlur={() => {
            // Defer so a click on a picker option still registers before
            // the picker is unmounted.
            setTimeout(() => setMention(null), 120);
          }}
          onKeyDown={onKeyDown}
          rows={effectiveRows}
          maxLength={5000}
          placeholder={placeholder}
          className={cn(compact && "min-h-0 resize-none py-1.5 text-sm")}
        />
        {showPicker ? (
          <MentionPicker
            agents={filtered}
            loading={agents === null}
            highlighted={effectiveHighlight}
            onHighlight={setHighlighted}
            onSelect={commitMention}
          />
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2">
        {compact ? null : (
          <p className="text-xs text-muted-foreground">
            ⌘/Ctrl+Enter to submit{onCancel ? " · Esc to cancel" : ""}
          </p>
        )}
        <div className={cn("flex items-center gap-2", compact && "ml-auto")}>
          {onCancel ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={onCancel}
            >
              Cancel
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={disabled || draft.trim().length === 0}
            onClick={() => void commit()}
            className={cn(compact && "h-7 px-3 text-xs")}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
