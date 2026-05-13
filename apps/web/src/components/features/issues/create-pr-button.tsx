"use client";

import { ExternalLink, GitBranch, GitMerge, GitPullRequest, GitPullRequestArrow, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { PullRequestStateBadge } from "@/components/features/pull-requests/pull-request-state-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiClientError, createPullRequestRequest, getIssuePullRequestRequest } from "@/lib/api-client";
import { mergePullRequestRequest } from "@/lib/api-client/projects";
import type { MergePullRequestInput, PullRequestDTO } from "@/lib/validations/pull-request-schema";

const MERGE_METHODS: Array<{ value: MergePullRequestInput["mergeMethod"]; label: string }> = [
  { value: "merge", label: "Create a merge commit" },
  { value: "squash", label: "Squash and merge" },
  { value: "rebase", label: "Rebase and merge" },
];

type Props = {
  issueId: string;
  projectId: string;
  defaultTitle: string;
  defaultBody: string;
  existingPrUrl?: string | null;
  onCreated?: (url: string) => void;
};

export function CreatePrButton({
  issueId,
  projectId,
  defaultTitle,
  defaultBody,
  existingPrUrl,
  onCreated,
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(defaultTitle);
  const [body, setBody] = useState(defaultBody);
  const [base, setBase] = useState("");
  const [draft, setDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdUrl, setCreatedUrl] = useState<string | null>(
    existingPrUrl ?? null,
  );
  const [createAnother, setCreateAnother] = useState(false);
  const [pr, setPr] = useState<PullRequestDTO | null>(null);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const tooltip = existingPrUrl ? "Pull request" : "Create pull request";

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    setOpen(next);
    if (next) {
      setTitle(defaultTitle);
      setBody(defaultBody);
      setBase("");
      setDraft(false);
      setError(null);
      setCreatedUrl(existingPrUrl ?? null);
      setCreateAnother(false);
      setPr(null);
      setMergeError(null);
      if (existingPrUrl) {
        getIssuePullRequestRequest(issueId)
          .then((data) => setPr(data))
          .catch(() => undefined);
      }
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Title is required");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const trimmedBase = base.trim();
      const result = await createPullRequestRequest(issueId, {
        title: trimmedTitle,
        body: body.trim(),
        draft,
        ...(trimmedBase ? { base: trimmedBase } : {}),
      });
      setCreatedUrl(result.url);
      setCreateAnother(false);
      onCreated?.(result.url);
      // Pull the persisted prUrl back into any server-rendered parent.
      router.refresh();
      getIssuePullRequestRequest(issueId)
        .then((data) => setPr(data))
        .catch(() => undefined);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create PR",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMerge(method: MergePullRequestInput["mergeMethod"]) {
    if (!pr) return;
    setMerging(true);
    setMergeError(null);
    try {
      await mergePullRequestRequest(projectId, pr.number, { mergeMethod: method });
      const updated = await getIssuePullRequestRequest(issueId);
      setPr(updated);
      router.refresh();
    } catch (err) {
      setMergeError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Failed to merge pull request",
      );
    } finally {
      setMerging(false);
    }
  }

  const showLink = createdUrl && !createAnother;

  return (
    <>
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => handleOpenChange(true)}
              aria-label={tooltip}
            >
              <GitPullRequestArrow className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{tooltip}</TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Create pull request</DialogTitle>
            <DialogDescription>
              Pushes the issue&apos;s branch to origin and runs{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                gh pr create
              </code>{" "}
              from the worktree.
            </DialogDescription>
          </DialogHeader>

          {showLink ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {existingPrUrl && createdUrl === existingPrUrl
                  ? "A pull request already exists for this issue."
                  : "Pull request created successfully."}
              </p>
              <div className="flex flex-col rounded-md border border-border/60">
                <div className="group flex items-start gap-3 px-3 py-2.5">
                  {pr ? (
                    <PullRequestStateBadge state={pr.state} />
                  ) : (
                    <GitPullRequest className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <a
                    href={createdUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 flex-1 text-sm transition-colors"
                  >
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="break-words font-medium">
                        {pr ? pr.title : defaultTitle}
                      </span>
                      {pr && (
                        <span className="text-xs text-muted-foreground">
                          #{pr.number}
                        </span>
                      )}
                      <ExternalLink className="size-3.5 self-center text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </div>
                    {pr && (
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
                        <GitBranch className="size-3 shrink-0" />
                        <span className="break-all font-mono">{pr.headBranch}</span>
                        <span>→</span>
                        <span className="break-all font-mono">{pr.baseBranch}</span>
                      </p>
                    )}
                  </a>
                  {pr?.state === "open" ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={merging}
                          className="shrink-0"
                        >
                          {merging ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <GitMerge className="size-3.5" />
                          )}
                          Merge
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {MERGE_METHODS.map((m) => (
                          <DropdownMenuItem
                            key={m.value}
                            onSelect={() => handleMerge(m.value)}
                          >
                            {m.label}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </div>
                {mergeError ? (
                  <div className="px-3 pb-2 text-xs text-destructive">{mergeError}</div>
                ) : null}
              </div>
              <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setCreateAnother(true)}
                >
                  Create another
                </Button>
                <Button type="button" onClick={() => handleOpenChange(false)}>
                  Close
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit} noValidate>
              <div className="space-y-2">
                <Label htmlFor="pr-title">Title</Label>
                <Input
                  id="pr-title"
                  autoFocus
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pr-body">Description</Label>
                <Textarea
                  id="pr-body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={8}
                  maxLength={20000}
                  disabled={submitting}
                />
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-2">
                  <Label htmlFor="pr-base">Base branch (optional)</Label>
                  <Input
                    id="pr-base"
                    placeholder="main"
                    value={base}
                    onChange={(e) => setBase(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={submitting}
                  />
                </div>
                <label className="flex items-center gap-2 text-sm sm:pb-2">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={draft}
                    onChange={(e) => setDraft(e.target.checked)}
                    disabled={submitting}
                  />
                  Draft
                </label>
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
                  onClick={() => handleOpenChange(false)}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Creating…" : "Create PR"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
