"use client";

import { Send } from "lucide-react";
import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { MentionPicker } from "@/components/features/issues/comments/mention-picker";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import type { AgentDTO } from "@/lib/validations/agent-schema";

type Props = {
  disabled?: boolean;
  placeholder?: string;
  // Optional agents list. When provided, typing `@` opens a mention
  // picker the same way the issue comment form does. Omit for free-form
  // chats where mentioning agents has no project context to dispatch
  // into.
  agents?: AgentDTO[];
  onSend: (text: string) => void;
};

export type ChatInputHandle = {
  focus: () => void;
};

// `@<query>` token ending at the cursor counts as an active mention.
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
  const start = before.length - query.length - 1;
  return { start, query };
}

export const ChatInput = forwardRef<ChatInputHandle, Props>(function ChatInput(
  { disabled = false, placeholder = "Message your agent…", agents, onSend },
  ref,
) {
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [mention, setMention] = useState<MentionState | null>(null);
  const [highlighted, setHighlighted] = useState(0);

  useImperativeHandle(ref, () => ({
    focus: () => textareaRef.current?.focus(),
  }));

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  const filtered = useMemo(() => {
    if (!mention || !agents) return [];
    const q = mention.query.toLowerCase();
    if (!q) return agents;
    const prefix: AgentDTO[] = [];
    const rest: AgentDTO[] = [];
    for (const a of agents) {
      const name = a.name.toLowerCase();
      if (name.startsWith(q)) prefix.push(a);
      else if (name.includes(q)) rest.push(a);
    }
    return [...prefix, ...rest];
  }, [mention, agents]);

  const effectiveHighlight =
    filtered.length > 0 ? Math.min(highlighted, filtered.length - 1) : 0;

  function refreshMentionFromTextarea() {
    if (!agents) return;
    const ta = textareaRef.current;
    if (!ta) return;
    const cursor = ta.selectionStart ?? ta.value.length;
    setMention(detectMention(ta.value, cursor));
  }

  function commitMention(agent: AgentDTO) {
    const ta = textareaRef.current;
    if (!ta || !mention) return;
    const cursor = ta.selectionStart ?? value.length;
    const before = value.slice(0, mention.start);
    const after = value.slice(cursor);
    const handle = agent.name.replace(/\s+/g, "-");
    const insert = `@${handle} `;
    const next = before + insert + after;
    setValue(next);
    setMention(null);
    const caret = (before + insert).length;
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  }

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setValue("");
    setMention(null);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Picker intercepts navigation/commit keys when active and there's at
    // least one candidate to pick.
    if (mention !== null && agents && filtered.length > 0) {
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

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  const showPicker = mention !== null && !disabled && Boolean(agents);

  return (
    <div className="border-t border-border/60 bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div
        className={cn(
          "relative flex items-end gap-2 rounded-xl border border-border/60 bg-background px-3 py-2 shadow-sm transition-colors",
          "focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30",
        )}
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (agents) {
              const cursor = e.target.selectionStart ?? e.target.value.length;
              setMention(detectMention(e.target.value, cursor));
            }
          }}
          onKeyUp={refreshMentionFromTextarea}
          onClick={refreshMentionFromTextarea}
          onBlur={() => {
            // Defer so a click on a picker option still registers.
            setTimeout(() => setMention(null), 120);
          }}
          onKeyDown={onKeyDown}
          disabled={disabled}
          placeholder={placeholder}
          className={cn(
            "max-h-[200px] flex-1 resize-none bg-transparent text-sm leading-relaxed outline-none",
            "placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
          )}
        />
        {showPicker ? (
          <MentionPicker
            agents={filtered}
            loading={false}
            highlighted={effectiveHighlight}
            onHighlight={setHighlighted}
            onSelect={commitMention}
          />
        ) : null}
        <Button
          type="button"
          size="icon-sm"
          aria-label="Send message"
          disabled={disabled || value.trim().length === 0}
          onClick={submit}
        >
          <Send />
        </Button>
      </div>
      <p className="mt-1.5 px-1 text-[11px] text-muted-foreground">
        Press <Kbd>Enter</Kbd> to send · <Kbd>Shift+Enter</Kbd> for newline
        {agents ? (
          <>
            {" "}
            · <Kbd>@</Kbd> to mention an agent
          </>
        ) : null}
      </p>
    </div>
  );
});
