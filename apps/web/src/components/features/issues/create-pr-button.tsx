"use client";

import { GitPullRequestArrow } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiClientError, createPullRequestRequest } from "@/lib/api-client";

type Props = {
  issueId: string;
  defaultTitle: string;
  defaultBody: string;
  existingPrUrl?: string | null;
  onCreated?: (url: string) => void;
};

export function CreatePrButton({
  issueId,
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
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create PR",
      );
    } finally {
      setSubmitting(false);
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
              <p className="text-sm">
                {existingPrUrl && createdUrl === existingPrUrl
                  ? "A pull request already exists for this issue."
                  : "Pull request created."}
              </p>
              <a
                href={createdUrl}
                target="_blank"
                rel="noreferrer"
                className="break-all text-sm text-primary underline"
              >
                {createdUrl}
              </a>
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
