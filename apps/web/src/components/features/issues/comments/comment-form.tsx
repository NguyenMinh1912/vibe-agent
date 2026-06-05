"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { CommentInput } from "./comment-input";

type Props = {
  initialValue?: string;
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  rows?: number;
  busy?: boolean;
  // Tight layout for places like the stream card's bottom-pinned bar,
  // where vertical room is at a premium. Hides the keyboard-hint line
  // and shrinks the editor (VIBE-292).
  compact?: boolean;
  onSubmit: (content: string) => Promise<boolean | void> | boolean | void;
  onCancel?: () => void;
  className?: string;
};

export function CommentForm({
  initialValue = "",
  placeholder = "Write a comment… mention an agent with @name",
  submitLabel = "Comment",
  autoFocus = false,
  busy = false,
  compact = false,
  onSubmit,
  onCancel,
  className,
}: Props) {
  const [draft, setDraft] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);

  async function commit() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setSubmitting(true);
    const ok = await onSubmit(trimmed);
    setSubmitting(false);
    if (ok !== false) {
      setDraft(initialValue);
    }
  }

  const disabled = submitting || busy;

  const input = (
    <CommentInput
      value={draft}
      onChange={setDraft}
      onSubmit={() => void commit()}
      onCancel={onCancel}
      disabled={disabled}
      autoFocus={autoFocus}
      placeholder={placeholder}
      compact={compact}
    />
  );

  if (compact) {
    return (
      <div className={cn("space-y-2", className)}>
        <div className="flex items-end gap-2">
          <div className="relative flex-1">{input}</div>
          {onCancel ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={onCancel}
              className="h-8 shrink-0 px-2 text-xs"
            >
              Cancel
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={disabled || draft.trim().length === 0}
            onClick={() => void commit()}
            className="h-8 shrink-0 px-3 text-xs"
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="relative">{input}</div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          ⌘/Ctrl+Enter to submit{onCancel ? " · Esc to cancel" : ""}
        </p>
        <div className="flex items-center gap-2">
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
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
