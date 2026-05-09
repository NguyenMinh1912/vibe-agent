"use client";

import { HelpCircle, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { JqlParseError, parseIssueQuery } from "@/lib/issue-search";

const DEBOUNCE_MS = 300;

// Search input for the JQL-style issue query language. Validates the
// draft as the user types and only forwards parseable values upstream so
// every keystroke doesn't fire a request.
export function IssueSearchInput({
  value,
  onChange,
  serverError,
}: {
  value: string;
  onChange: (next: string) => void;
  serverError?: string | null;
}) {
  const [draft, setDraft] = useState(value);
  const [parseError, setParseError] = useState<string | null>(null);
  const lastEmitted = useRef(value);

  // Reflect external resets (e.g. clear button on the parent) into the draft.
  useEffect(() => {
    if (value !== lastEmitted.current) {
      setDraft(value);
      setParseError(null);
      lastEmitted.current = value;
    }
  }, [value]);

  useEffect(() => {
    if (draft === lastEmitted.current) return;
    const id = setTimeout(() => {
      try {
        parseIssueQuery(draft);
      } catch (err) {
        if (err instanceof JqlParseError) {
          setParseError(err.message);
          return;
        }
        throw err;
      }
      setParseError(null);
      lastEmitted.current = draft;
      onChange(draft);
    }, DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [draft, onChange]);

  const showError = parseError ?? serverError ?? null;
  const hasValue = draft.length > 0;

  return (
    <div className="flex flex-col gap-1">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder='Search… e.g. status = done AND priority = high'
          aria-label="Search issues"
          aria-invalid={showError != null || undefined}
          className="h-8 pl-7 pr-16"
        />
        <div className="absolute right-1 flex items-center gap-0.5">
          {hasValue ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setDraft("");
                setParseError(null);
                lastEmitted.current = "";
                onChange("");
              }}
              className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
          <SyntaxHelp />
        </div>
      </div>
      {showError ? (
        <p className="text-xs text-destructive" role="alert">
          {showError}
        </p>
      ) : null}
    </div>
  );
}

function SyntaxHelp() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6 text-muted-foreground"
          aria-label="Search syntax help"
        >
          <HelpCircle className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-sm p-3 text-xs">
        <p className="mb-2 font-medium text-foreground">Search syntax</p>
        <p className="mb-2 text-muted-foreground">
          Type plain words for a quick text search, or use a JQL-style query
          to combine filters.
        </p>
        <ul className="space-y-1 text-muted-foreground">
          <li>
            <code className="font-mono text-[11px]">status = done</code>
          </li>
          <li>
            <code className="font-mono text-[11px]">
              priority IN (high, urgent)
            </code>
          </li>
          <li>
            <code className="font-mono text-[11px]">
              text ~ &quot;login bug&quot;
            </code>
          </li>
          <li>
            <code className="font-mono text-[11px]">
              created &gt;= 2024-01-01
            </code>
          </li>
          <li>
            <code className="font-mono text-[11px]">
              hasPR = true AND status != done
            </code>
          </li>
          <li>
            <code className="font-mono text-[11px]">
              description IS EMPTY
            </code>
          </li>
        </ul>
        <p className="mt-2 text-muted-foreground">
          Fields: status, priority, key, title, description, text, type,
          created, updated, hasPR. Operators: =, !=, &lt;, &lt;=, &gt;,
          &gt;=, ~, !~, IN, NOT IN, IS EMPTY, IS NOT EMPTY. Combine with
          AND, OR, NOT and parentheses.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
