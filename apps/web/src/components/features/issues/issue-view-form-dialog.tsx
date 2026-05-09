"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiClientError } from "@/lib/api-client/fetch";
import {
  createIssueViewRequest,
  updateIssueViewRequest,
} from "@/lib/api-client/issue-views";
import {
  type BuilderRow,
  JqlParseError,
  deserializeJql,
  parseIssueQuery,
  serializeRows,
} from "@/lib/issue-search";
import type { IssueViewDTO } from "@/lib/validations/issue-view-schema";

import { IssueQueryBuilder } from "./issue-query-builder";

type Mode = "builder" | "advanced";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  view: IssueViewDTO | null;
  // When editing a view, defaults are read from `view`. When creating a new
  // one, optional `defaultJql` lets the parent prefill the field from the
  // current search bar so the user can save what they're looking at.
  defaultJql?: string;
  onSaved: (view: IssueViewDTO) => void;
};

export function IssueViewFormDialog({
  open,
  onOpenChange,
  projectId,
  view,
  defaultJql,
  onSaved,
}: Props) {
  const editing = view != null;
  const [name, setName] = useState("");
  // The builder works off `rows`; advanced mode works off `jql`. Whichever
  // mode the user is in is the source of truth — we sync the other side
  // on submit and on mode-toggle so the dialog only ever has one of them
  // edited at a time.
  const [mode, setMode] = useState<Mode>("builder");
  const [rows, setRows] = useState<BuilderRow[]>([]);
  const [jql, setJql] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const seed = view ? view.jql : (defaultJql ?? "");
    setName(view?.name ?? "");
    setJql(seed);
    const parsed = deserializeJql(seed);
    if (parsed) {
      setRows(parsed);
      setMode("builder");
    } else {
      setRows([]);
      // The seed uses syntax the builder can't render (OR / NOT / unknown
      // field). Drop into advanced mode rather than silently throwing the
      // user's existing JQL away.
      setMode("advanced");
    }
    setError(null);
  }, [open, view, defaultJql]);

  // Builder mode is the source of truth → keep `jql` in sync as the user
  // edits rows so submitting always sees a fresh string.
  const builderJql = useMemo(
    () => (mode === "builder" ? serializeRows(rows) : jql),
    [mode, rows, jql],
  );

  function switchMode(next: Mode) {
    if (next === mode) return;
    if (next === "advanced") {
      // Builder → Advanced: serialize rows so the user can keep editing.
      setJql(serializeRows(rows));
      setError(null);
      setMode("advanced");
      return;
    }
    // Advanced → Builder: only allow if the JQL fits the builder model.
    const trimmed = jql.trim();
    if (trimmed.length === 0) {
      setRows([]);
      setError(null);
      setMode("builder");
      return;
    }
    const parsed = deserializeJql(trimmed);
    if (!parsed) {
      setError(
        "This filter uses syntax the visual builder can't render (OR / NOT / unknown field). Edit it here or simplify it first.",
      );
      return;
    }
    setRows(parsed);
    setError(null);
    setMode("builder");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setError("Name is required");
      return;
    }
    const trimmedJql = builderJql.trim();
    if (trimmedJql.length > 0) {
      try {
        parseIssueQuery(trimmedJql);
      } catch (err) {
        if (err instanceof JqlParseError) {
          setError(`Invalid filter: ${err.message}`);
          return;
        }
        throw err;
      }
    }

    setSubmitting(true);
    try {
      const saved = editing
        ? await updateIssueViewRequest(projectId, view.id, {
            name: trimmedName,
            jql: trimmedJql,
          })
        : await createIssueViewRequest(projectId, {
            name: trimmedName,
            jql: trimmedJql,
          });
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to save view",
      );
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit view" : "New view"}</DialogTitle>
          <DialogDescription>
            Save a filtered slice of this project&rsquo;s issues as a tab.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <Label htmlFor="view-name">Name</Label>
            <Input
              id="view-name"
              autoFocus
              placeholder="Active"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={80}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Filter</Label>
              <div className="flex items-center gap-1 rounded-md border border-border p-0.5 text-xs">
                <ModeToggleButton
                  active={mode === "builder"}
                  onClick={() => switchMode("builder")}
                >
                  Visual
                </ModeToggleButton>
                <ModeToggleButton
                  active={mode === "advanced"}
                  onClick={() => switchMode("advanced")}
                >
                  JQL
                </ModeToggleButton>
              </div>
            </div>
            {mode === "builder" ? (
              <IssueQueryBuilder
                projectId={projectId}
                rows={rows}
                onChange={setRows}
              />
            ) : (
              <Textarea
                id="view-jql"
                placeholder='e.g. status IN (todo, in_progress) AND priority != low'
                value={jql}
                onChange={(e) => setJql(e.target.value)}
                rows={4}
                maxLength={2000}
                className="font-mono text-xs"
              />
            )}
            <p className="text-xs text-muted-foreground">
              Leave blank to show every issue in the project.
            </p>
            {builderJql.length > 0 && mode === "builder" ? (
              <pre className="overflow-x-auto rounded bg-muted/50 px-2 py-1 font-mono text-[11px] text-muted-foreground">
                {builderJql}
              </pre>
            ) : null}
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? editing
                  ? "Saving…"
                  : "Creating…"
                : editing
                  ? "Save view"
                  : "Create view"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ModeToggleButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={
        "rounded px-2 py-0.5 transition-colors " +
        (active
          ? "bg-muted text-foreground"
          : "text-muted-foreground hover:text-foreground")
      }
    >
      {children}
    </button>
  );
}
