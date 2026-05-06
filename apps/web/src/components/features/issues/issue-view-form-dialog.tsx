"use client";

import { useEffect, useState, type FormEvent } from "react";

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
import { JqlParseError, parseIssueQuery } from "@/lib/issue-search";
import type { IssueViewDTO } from "@/lib/validations/issue-view-schema";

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
  const [jql, setJql] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (view) {
      setName(view.name);
      setJql(view.jql);
    } else {
      setName("");
      setJql(defaultJql ?? "");
    }
    setError(null);
  }, [open, view, defaultJql]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setError("Name is required");
      return;
    }
    const trimmedJql = jql.trim();
    if (trimmedJql.length > 0) {
      try {
        parseIssueQuery(trimmedJql);
      } catch (err) {
        if (err instanceof JqlParseError) {
          setError(`Invalid JQL: ${err.message}`);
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? "Edit view" : "New view"}</DialogTitle>
          <DialogDescription>
            Save a JQL-style filter as a tab above the issues list.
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
            <Label htmlFor="view-jql">Filter (JQL)</Label>
            <Textarea
              id="view-jql"
              placeholder='e.g. status IN (todo, in_progress) AND priority != low'
              value={jql}
              onChange={(e) => setJql(e.target.value)}
              rows={3}
              maxLength={2000}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              Leave blank to show every issue in the project.
            </p>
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
