"use client";

import { useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Props = {
  initialValue?: string;
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  rows?: number;
  busy?: boolean;
  onSubmit: (content: string) => Promise<boolean | void> | boolean | void;
  onCancel?: () => void;
  className?: string;
};

export function CommentForm({
  initialValue = "",
  placeholder = "Write a comment…",
  submitLabel = "Comment",
  autoFocus = false,
  rows = 3,
  busy = false,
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

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape" && onCancel) {
      e.preventDefault();
      onCancel();
    }
  }

  const disabled = submitting || busy;

  return (
    <div className={cn("space-y-2", className)}>
      <Textarea
        value={draft}
        autoFocus={autoFocus}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        rows={rows}
        maxLength={5000}
        placeholder={placeholder}
      />
      <div className="flex items-center justify-between">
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
