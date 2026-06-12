"use client";

import { Check, ChevronsUpDown, GitBranch, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

// Mirrors the git-ref validation in WorktreeBaseBranchField — used to decide
// whether a typed-but-unlisted branch name can be offered as a custom option
// (so the field keeps working when the host can't supply a branch list).
const VALID_BRANCH = /^[^\s~^:?*[\\]+$/;

type Props = {
  /** Selected branch; empty string means "no override / current branch". */
  value: string;
  onChange: (value: string) => void;
  branches: string[];
  currentBranch: string | null;
  disabled?: boolean;
  id?: string;
};

export function BranchCombobox({
  value,
  onChange,
  branches,
  currentBranch,
  disabled,
  id,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  // Focus the search box each time the popover opens.
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  function toggle() {
    setQuery("");
    setOpen((prev) => !prev);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter((b) => b.toLowerCase().includes(q));
  }, [branches, query]);

  // Offer the typed value as a custom branch when it's valid and not already
  // an exact match in the list.
  const typed = query.trim();
  const showCustom =
    typed.length > 0 &&
    VALID_BRANCH.test(typed) &&
    !branches.some((b) => b === typed);

  function select(branch: string) {
    onChange(branch);
    setOpen(false);
  }

  const placeholder = currentBranch ?? "main";

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        id={id}
        disabled={disabled}
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          "flex h-8 w-full items-center gap-2 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0 focus-visible:border-ring",
          "disabled:cursor-not-allowed disabled:opacity-50",
        )}
      >
        <GitBranch className="size-4 shrink-0 text-muted-foreground" />
        {value ? (
          <span className="truncate font-mono">{value}</span>
        ) : (
          <span className="truncate text-muted-foreground">
            {placeholder}{" "}
            <span className="text-muted-foreground/70">(current branch)</span>
          </span>
        )}
        {value ? (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Clear base branch"
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
            className="ml-auto rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </span>
        ) : null}
        <ChevronsUpDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground",
            value ? "" : "ml-auto",
          )}
        />
      </button>

      {open ? (
        <div className="absolute left-0 top-9 z-50 w-full rounded-md border border-border bg-popover shadow-md">
          <div className="border-b p-2">
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search branches…"
              spellCheck={false}
              autoComplete="off"
              className="h-7 w-full rounded-sm bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <ul className="max-h-60 overflow-y-auto py-1" role="listbox">
            {/* Default option: branch from the repo's current branch. */}
            <li>
              <button
                type="button"
                onClick={() => select("")}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent",
                  !value && "bg-accent",
                )}
              >
                <Check
                  className={cn("size-4 shrink-0", value ? "opacity-0" : "")}
                />
                <span className="text-muted-foreground">
                  Current branch{" "}
                  <code className="font-mono">{placeholder}</code>
                </span>
              </button>
            </li>

            {filtered.map((branch) => (
              <li key={branch}>
                <button
                  type="button"
                  onClick={() => select(branch)}
                  className={cn(
                    "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent",
                    value === branch && "bg-accent",
                  )}
                >
                  <Check
                    className={cn(
                      "size-4 shrink-0",
                      value === branch ? "" : "opacity-0",
                    )}
                  />
                  <span className="truncate font-mono">{branch}</span>
                  {branch === currentBranch ? (
                    <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">
                      current
                    </span>
                  ) : null}
                </button>
              </li>
            ))}

            {showCustom ? (
              <li>
                <button
                  type="button"
                  onClick={() => select(typed)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent"
                >
                  <Check className="size-4 shrink-0 opacity-0" />
                  <span className="truncate">
                    Use{" "}
                    <code className="font-mono">{typed}</code>
                  </span>
                </button>
              </li>
            ) : null}

            {filtered.length === 0 && !showCustom ? (
              <li className="px-3 py-2 text-center text-sm text-muted-foreground">
                No matching branches
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
