"use client";

import { GitBranch, Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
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
import {
  ApiClientError,
  createIssueRequest,
  listIssuesRequest,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { IssueDTO } from "@/lib/validations/issue-schema";

type Props = {
  projectId: string;
  projectKey: string;
  /** Page title used to seed the new-issue title field. */
  pageTitle?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const ACTIVE_STATUSES = ["backlog", "todo", "in_progress", "in_review"] as const;

export function EditDocsDialog({
  projectId,
  projectKey,
  pageTitle,
  open,
  onOpenChange,
}: Props) {
  const router = useRouter();
  const [issues, setIssues] = useState<IssueDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset form state and start the lazy fetch when the dialog reopens
    setError(null);
    setTitle(pageTitle ? `Update docs: ${pageTitle}` : "Update docs");
    setLoading(true);
    listIssuesRequest({
      projectId,
      pageSize: 50,
      status: [...ACTIVE_STATUSES],
    })
      .then((page) => {
        if (cancelled) return;
        setIssues(page.items);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to load existing issues",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, projectId, pageTitle]);

  function navigateToEdit(issueId: string) {
    onOpenChange(false);
    router.push(`/docs/${projectKey}?editIssueId=${issueId}`);
    router.refresh();
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Title is required");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const issue = await createIssueRequest({
        projectId,
        title: title.trim(),
      });
      navigateToEdit(issue.id);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create issue",
      );
      setCreating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitBranch className="size-4 text-primary" />
            Edit docs in a worktree
          </DialogTitle>
          <DialogDescription>
            Each docs edit session runs inside an issue&rsquo;s isolated git
            worktree, so your changes can be reviewed and shipped through the
            normal agent workflow.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleCreate} className="space-y-3" noValidate>
          <div className="space-y-2">
            <Label htmlFor="docs-issue-title">Create a new issue</Label>
            <div className="flex gap-2">
              <Input
                id="docs-issue-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Update docs"
                maxLength={200}
                disabled={creating}
                autoFocus
              />
              <Button type="submit" disabled={creating}>
                {creating ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
                Create &amp; edit
              </Button>
            </div>
          </div>
        </form>

        <div className="space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Or resume an existing issue
          </p>
          <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
            {loading ? (
              <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin" />
                Loading issues…
              </div>
            ) : issues.length === 0 ? (
              <p className="rounded-md border border-dashed border-border/60 bg-muted/30 px-3 py-4 text-center text-xs text-muted-foreground">
                No active issues yet.
              </p>
            ) : (
              issues.map((issue) => (
                <button
                  key={issue.id}
                  type="button"
                  onClick={() => navigateToEdit(issue.id)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-md border border-border/60 bg-background px-3 py-2 text-left transition-colors",
                    "hover:border-ring hover:bg-accent",
                  )}
                >
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {issue.key}
                  </span>
                  <span className="flex-1 truncate text-sm">{issue.title}</span>
                  <span className="shrink-0 rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                    {issue.status.replace("_", " ")}
                  </span>
                </button>
              ))
            )}
          </div>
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
            disabled={creating}
          >
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
