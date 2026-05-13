"use client";

import { Check, ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  PriorityIcon,
  StatusIcon,
} from "@/components/ui";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { ApiClientError, updateIssueRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import {
  type IssueDTO,
  type IssuePriority,
  type IssueStatus,
  type UpdateIssueInput,
} from "@/lib/validations/issue-schema";
import type { IssueTypeDTO } from "@/lib/validations/issue-type-schema";

import {
  PRIORITY_LABEL_DB,
  PRIORITY_OPTIONS,
  STATUS_LABEL_DB,
  STATUS_OPTIONS,
  dbPriorityToIcon,
  dbStatusToIcon,
} from "./issue-display";
import { IssueCleanDialog, isEndStatus } from "./issue-clean-dialog";

export function useInlineIssue(initial: IssueDTO) {
  const router = useRouter();
  // Reset local state when the parent provides a different issue
  // (e.g. drawer switches between issues).
  const [issue, setIssue] = useState<IssueDTO>(initial);
  const [lastInitial, setLastInitial] = useState<IssueDTO>(initial);
  const [error, setError] = useState<string | null>(null);
  // When status moves to an end state (done/cancelled) we prompt the user
  // to clean up the agent sessions + worktree to reclaim disk space.
  const [cleanupForStatus, setCleanupForStatus] = useState<IssueStatus | null>(
    null,
  );
  // Sync local state to the parent-supplied issue whenever its reference
  // changes — the drawer's WS subscription propagates server-pushed updates
  // (status/priority/title/description) through `onIssueUpdate`, and the
  // parent re-renders with a fresh object. Without this we'd snapshot the
  // initial value and miss every subsequent realtime update.
  if (lastInitial !== initial) {
    const idChanged = lastInitial.id !== initial.id;
    setLastInitial(initial);
    setIssue(initial);
    if (idChanged) {
      setError(null);
      setCleanupForStatus(null);
    }
  }

  const save = useCallback(
    async (patch: UpdateIssueInput) => {
      setError(null);
      const previousStatus = issue.status;
      // Prompt for cleanup in parallel with the status update — the dialog
      // doesn't depend on the server response, so waiting for the PATCH
      // round-trip just makes the UI feel sluggish.
      const nextStatus = patch.status;
      const showingCleanupEagerly =
        nextStatus !== undefined &&
        nextStatus !== previousStatus &&
        isEndStatus(nextStatus);
      if (showingCleanupEagerly && nextStatus) {
        setCleanupForStatus(nextStatus);
      }
      try {
        const updated = await updateIssueRequest(issue.id, patch);
        setIssue(updated);
        router.refresh();
        return true;
      } catch (err) {
        if (showingCleanupEagerly) {
          setCleanupForStatus(null);
        }
        setError(
          err instanceof ApiClientError ? err.message : "Failed to save",
        );
        return false;
      }
    },
    [issue.id, issue.status, router],
  );

  const cleanupDialog = (
    <IssueCleanDialog
      open={cleanupForStatus !== null}
      onOpenChange={(next) => {
        if (!next) setCleanupForStatus(null);
      }}
      issueId={issue.id}
      status={cleanupForStatus ?? issue.status}
      onCleaned={() => router.refresh()}
    />
  );

  return { issue, error, save, cleanupDialog };
}

type InlineTitleProps = {
  value: string;
  onSave: (next: string) => Promise<boolean> | void;
  className?: string;
};

export function InlineTitle({ value, onSave, className }: InlineTitleProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);

  function start() {
    setDraft(value);
    setEditing(true);
  }

  async function commit() {
    const next = draft.trim();
    if (!next || next === value) {
      setEditing(false);
      return;
    }
    setSaving(true);
    const ok = await onSave(next);
    setSaving(false);
    setEditing(false);
    if (!ok) setDraft(value);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setDraft(value);
      setEditing(false);
    }
  }

  if (editing) {
    return (
      <Input
        autoFocus
        value={draft}
        disabled={saving}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        maxLength={200}
        className={cn("h-auto py-1", className)}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={start}
      className={cn(
        "block w-full rounded-sm text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {value}
    </button>
  );
}

type InlineDescriptionProps = {
  value: string | null;
  onSave: (next: string | null) => Promise<boolean> | void;
  /** Enables the `@file` picker, scoped to this project's repo. */
  projectId?: string | null;
};

// Read-only descriptions taller than this collapse behind a "Show more"
// toggle so long content doesn't push sessions/comments off-screen.
const DESCRIPTION_COLLAPSE_PX = 240;

export function InlineDescription({
  value,
  onSave,
  projectId,
}: InlineDescriptionProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string | null>(value);
  const [saving, setSaving] = useState(false);
  const [collapsed, setCollapsed] = useState(true);
  const [naturalHeight, setNaturalHeight] = useState(0);
  const measureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editing) return;
    const el = measureRef.current;
    if (!el) return;
    setNaturalHeight(el.getBoundingClientRect().height);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setNaturalHeight(entry.contentRect.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [editing, value]);

  const isOverflowing = naturalHeight > DESCRIPTION_COLLAPSE_PX;
  const showCollapsed = collapsed && isOverflowing;

  function start() {
    setDraft(value);
    setEditing(true);
  }

  async function commit() {
    if (saving) return;
    const next = draft;
    if ((next ?? null) === (value ?? null)) {
      setEditing(false);
      return;
    }
    setSaving(true);
    const ok = await onSave(next);
    setSaving(false);
    setEditing(false);
    if (!ok) setDraft(value);
  }

  const handleKeyDown = (event: globalThis.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setDraft(value);
      setEditing(false);
      return true;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void commit();
      return true;
    }
    return false;
  };

  if (editing) {
    return (
      <div className="space-y-1">
        <div className="rounded-md border border-input bg-transparent p-3 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring">
          <RichTextEditor
            value={draft}
            autoFocus
            placeholder="Add a description…  Press / for commands, # for files"
            projectId={projectId}
            onChange={(html) => setDraft(html)}
            onBlur={commit}
            onKeyDown={handleKeyDown}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          ⌘/Ctrl+Enter to save · Esc to cancel · / for blocks
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="relative">
        <button
          type="button"
          onClick={start}
          className="block w-full rounded-sm p-2 -mx-2 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div
            className={cn(
              "overflow-hidden",
              showCollapsed ? "max-h-60" : "max-h-none",
            )}
          >
            <div ref={measureRef}>
              {value ? (
                <RichTextEditor value={value} editable={false} hideBubbleMenu />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Add a description…
                </p>
              )}
            </div>
          </div>
        </button>
        {showCollapsed ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-background to-transparent"
          />
        ) : null}
      </div>
      {isOverflowing ? (
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="rounded text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {collapsed ? "Show more" : "Show less"}
        </button>
      ) : null}
    </div>
  );
}

const INLINE_TRIGGER_CLASS = cn(
  "inline-flex items-center gap-2 rounded-md px-1.5 py-0.5 text-sm transition-colors",
  "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
);

const FIELD_TRIGGER_CLASS = cn(
  "flex h-8 w-full items-center gap-2 rounded-md border border-input bg-transparent px-2.5 text-sm transition-colors",
  "hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

type StatusDropdownProps = {
  value: IssueStatus;
  onChange: (next: IssueStatus) => void;
  variant?: "inline" | "field";
};

export function StatusDropdown({
  value,
  onChange,
  variant = "inline",
}: StatusDropdownProps) {
  const isField = variant === "field";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={isField ? FIELD_TRIGGER_CLASS : INLINE_TRIGGER_CLASS}>
        <StatusIcon status={dbStatusToIcon(value)} />
        <span className={isField ? "flex-1 text-left" : ""}>{STATUS_LABEL_DB[value]}</span>
        {isField ? <ChevronDown className="size-3.5 shrink-0 opacity-50" /> : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className={isField ? "w-[--radix-dropdown-menu-trigger-width]" : undefined}
      >
        {STATUS_OPTIONS.map((s) => (
          <DropdownMenuItem
            key={s}
            onSelect={() => { if (s !== value) onChange(s); }}
            className="gap-2"
          >
            <StatusIcon status={dbStatusToIcon(s)} />
            <span className="flex-1">{STATUS_LABEL_DB[s]}</span>
            {s === value ? <Check className="size-4" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type PriorityDropdownProps = {
  value: IssuePriority;
  onChange: (next: IssuePriority) => void;
  variant?: "inline" | "field";
};

export function PriorityDropdown({
  value,
  onChange,
  variant = "inline",
}: PriorityDropdownProps) {
  const isField = variant === "field";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={isField ? FIELD_TRIGGER_CLASS : INLINE_TRIGGER_CLASS}>
        <PriorityIcon priority={dbPriorityToIcon(value)} />
        <span className={isField ? "flex-1 text-left" : ""}>{PRIORITY_LABEL_DB[value]}</span>
        {isField ? <ChevronDown className="size-3.5 shrink-0 opacity-50" /> : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className={isField ? "w-[--radix-dropdown-menu-trigger-width]" : undefined}
      >
        {PRIORITY_OPTIONS.map((p) => (
          <DropdownMenuItem
            key={p}
            onSelect={() => { if (p !== value) onChange(p); }}
            className="gap-2"
          >
            <PriorityIcon priority={dbPriorityToIcon(p)} />
            <span className="flex-1">{PRIORITY_LABEL_DB[p]}</span>
            {p === value ? <Check className="size-4" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type TypeDropdownProps = {
  value: string;
  onChange: (next: string) => void;
  issueTypes: IssueTypeDTO[];
  variant?: "inline" | "field";
};

export function TypeDropdown({
  value,
  onChange,
  issueTypes,
  variant = "inline",
}: TypeDropdownProps) {
  const isField = variant === "field";
  const selectedType = issueTypes.find((t) => t.id === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={isField ? FIELD_TRIGGER_CLASS : INLINE_TRIGGER_CLASS}>
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: selectedType?.color ?? "#6B7280" }}
        />
        <span className={isField ? "flex-1 text-left" : ""}>{selectedType?.name ?? "No type"}</span>
        {isField ? <ChevronDown className="size-3.5 shrink-0 opacity-50" /> : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className={isField ? "w-[--radix-dropdown-menu-trigger-width]" : undefined}
      >
        <DropdownMenuItem onSelect={() => onChange("")} className="gap-2">
          <span className="size-2.5 shrink-0 rounded-full bg-muted-foreground/30" />
          <span className="flex-1">No type</span>
          {value === "" ? <Check className="size-4" /> : null}
        </DropdownMenuItem>
        {issueTypes.map((t) => (
          <DropdownMenuItem
            key={t.id}
            onSelect={() => { if (t.id !== value) onChange(t.id); }}
            className="gap-2"
          >
            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
            <span className="flex-1">{t.name}</span>
            {t.id === value ? <Check className="size-4" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type InlineStatusProps = {
  value: IssueStatus;
  onSave: (next: IssueStatus) => Promise<boolean> | void;
};

export function InlineStatus({ value, onSave }: InlineStatusProps) {
  return <StatusDropdown value={value} onChange={(next) => void onSave(next)} />;
}

type InlinePriorityProps = {
  value: IssuePriority;
  onSave: (next: IssuePriority) => Promise<boolean> | void;
};

export function InlinePriority({ value, onSave }: InlinePriorityProps) {
  return <PriorityDropdown value={value} onChange={(next) => void onSave(next)} />;
}
