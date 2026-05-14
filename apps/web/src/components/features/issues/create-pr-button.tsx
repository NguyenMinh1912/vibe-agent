"use client";

import {
  AlertCircle,
  ExternalLink,
  GitBranch,
  GitMerge,
  GitPullRequest,
  GitPullRequestArrow,
  Loader2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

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
import {
  ApiClientError,
  createPullRequestRequest,
  getIssuePullRequestRequest,
  getIssueRequest,
} from "@/lib/api-client";
import { mergePullRequestRequest } from "@/lib/api-client/projects";
import type { PrCreationStatus } from "@/lib/validations/issue-schema";
import type {
  MergePullRequestInput,
  PullRequestDTO,
} from "@/lib/validations/pull-request-schema";

const MERGE_METHODS: Array<{ value: MergePullRequestInput["mergeMethod"]; label: string }> = [
  { value: "merge", label: "Create a merge commit" },
  { value: "squash", label: "Squash and merge" },
  { value: "rebase", label: "Rebase and merge" },
];

const PR_SETTLEMENT_POLL_MS = 2000;
// Bail after ~5 minutes — well past any normal `git push` + `gh pr create`.
// If we hit this, the toast surfaces a timeout error and the polling
// `useEffect` keeps watching in the background.
const PR_SETTLEMENT_TIMEOUT_MS = 5 * 60_000;

async function waitForPrSettlement(
  issueId: string,
): Promise<{ url: string | null }> {
  const start = Date.now();
  while (Date.now() - start < PR_SETTLEMENT_TIMEOUT_MS) {
    await new Promise((r) => setTimeout(r, PR_SETTLEMENT_POLL_MS));
    let issue: Awaited<ReturnType<typeof getIssueRequest>>;
    try {
      issue = await getIssueRequest(issueId);
    } catch {
      continue;
    }
    if (issue.prCreationStatus === "pending") continue;
    if (issue.prCreationStatus === "failed") {
      throw new Error(issue.prCreationError ?? "PR creation failed");
    }
    return { url: issue.prUrl };
  }
  throw new Error("Timed out waiting for pull request creation");
}

type LocalObservation = {
  // "settled" observations only — the status the polling effect saw
  // after the server finished. Polling never writes a pending status
  // here; pending is covered by the `jobInFlight` flag.
  status: "idle" | "failed";
  url: string | null;
  error: string | null;
};

type Props = {
  issueId: string;
  projectId: string;
  defaultTitle: string;
  defaultBody: string;
  existingPrUrl?: string | null;
  prCreationStatus?: PrCreationStatus;
  prCreationError?: string | null;
  onCreated?: (url: string) => void;
};

export function CreatePrButton({
  issueId,
  projectId,
  defaultTitle,
  defaultBody,
  existingPrUrl,
  prCreationStatus,
  prCreationError,
  onCreated,
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(defaultTitle);
  const [body, setBody] = useState(defaultBody);
  const [base, setBase] = useState("");
  const [draft, setDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createAnother, setCreateAnother] = useState(false);
  const [pr, setPr] = useState<PullRequestDTO | null>(null);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  // True while a job we submitted is in flight and we haven't seen it
  // settle yet — covers the dedicated issue page (server-rendered, no
  // live `issue.updated` stream) where `prCreationStatus` stays stale
  // until the next navigation.
  const [jobInFlight, setJobInFlight] = useState(false);
  // Last settled observation from our poller. Lets us beat stale
  // server-rendered props by preferring this when present.
  const [localObservation, setLocalObservation] =
    useState<LocalObservation | null>(null);

  const onCreatedRef = useRef(onCreated);
  useEffect(() => {
    onCreatedRef.current = onCreated;
  });

  const status: PrCreationStatus = jobInFlight
    ? "pending"
    : (localObservation?.status ?? prCreationStatus ?? "idle");
  const url = jobInFlight
    ? null
    : (localObservation?.url ?? existingPrUrl ?? null);
  const errorMessage = jobInFlight
    ? null
    : (localObservation?.error ?? prCreationError ?? null);
  const isPending = status === "pending";
  const isFailed = status === "failed";

  const tooltip = isPending
    ? "Creating pull request…"
    : isFailed
      ? `PR creation failed: ${errorMessage ?? "unknown error"}`
      : url
        ? "Pull request"
        : "Create pull request";

  // While a job is in flight, poll the issue endpoint as a fallback so
  // the dedicated issue page (no project-issues subscription) still
  // settles. Stops as soon as the status leaves "pending".
  useEffect(() => {
    if (!isPending) return;
    let cancelled = false;
    const interval = setInterval(async () => {
      try {
        const issue = await getIssueRequest(issueId);
        if (cancelled) return;
        if (issue.prCreationStatus === "pending") return;
        setJobInFlight(false);
        setLocalObservation({
          status: issue.prCreationStatus,
          url: issue.prUrl,
          error: issue.prCreationError,
        });
        if (issue.prUrl) {
          onCreatedRef.current?.(issue.prUrl);
          router.refresh();
          getIssuePullRequestRequest(issueId)
            .then((data) => {
              if (!cancelled) setPr(data);
            })
            .catch(() => undefined);
        }
      } catch {
        // Network blip — keep polling on the next tick.
      }
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isPending, issueId, router]);

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    setOpen(next);
    if (next) {
      setTitle(defaultTitle);
      setBody(defaultBody);
      setBase("");
      setDraft(false);
      setFormError(null);
      setCreateAnother(false);
      setPr(null);
      setMergeError(null);
      if (url) {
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
      setFormError("Title is required");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    const trimmedBase = base.trim();
    try {
      // Validate + accept the job synchronously so we can surface
      // server-side validation errors inline in the dialog rather than
      // through a generic toast.
      await createPullRequestRequest(issueId, {
        title: trimmedTitle,
        body: body.trim(),
        draft,
        ...(trimmedBase ? { base: trimmedBase } : {}),
      });
    } catch (err) {
      setFormError(
        err instanceof ApiClientError ? err.message : "Failed to create PR",
      );
      setSubmitting(false);
      return;
    }

    // The 202 is in. Close the dialog and let a single `toast.promise`
    // own the loading → success/error transition so the two can't drift.
    setJobInFlight(true);
    setLocalObservation(null);
    setCreateAnother(false);
    setOpen(false);
    router.refresh();

    const completion = waitForPrSettlement(issueId);
    toast.promise(completion, {
      loading: "Creating pull request…",
      success: "Pull request created",
      error: (err) =>
        err instanceof Error ? err.message : "Failed to create PR",
    });

    completion
      .then((result) => {
        setJobInFlight(false);
        setLocalObservation({ status: "idle", url: result.url, error: null });
        if (result.url) {
          onCreatedRef.current?.(result.url);
          router.refresh();
          getIssuePullRequestRequest(issueId)
            .then((data) => setPr(data))
            .catch(() => undefined);
        }
      })
      .catch((err) => {
        setJobInFlight(false);
        setLocalObservation({
          status: "failed",
          url: null,
          error: err instanceof Error ? err.message : String(err),
        });
      })
      .finally(() => setSubmitting(false));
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

  const showLink = !!url && !createAnother && !isPending;
  const showFailure = isFailed && !createAnother && !url;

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
              className="relative"
            >
              <GitPullRequestArrow className="size-4" />
              {isPending ? (
                <Loader2 className="absolute -right-0.5 -top-0.5 size-3 animate-spin text-primary" />
              ) : isFailed ? (
                <AlertCircle className="absolute -right-0.5 -top-0.5 size-3 text-destructive" />
              ) : null}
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
              from the worktree. Uncommitted changes are auto-committed
              before the push.
            </DialogDescription>
          </DialogHeader>

          {showFailure ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-3">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium text-destructive">
                    PR creation failed
                  </p>
                  <p className="mt-0.5 break-words text-xs text-muted-foreground">
                    {errorMessage ?? "Unknown error"}
                  </p>
                </div>
              </div>
              <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setCreateAnother(true)}
                >
                  Try again
                </Button>
                <Button type="button" onClick={() => handleOpenChange(false)}>
                  Close
                </Button>
              </DialogFooter>
            </div>
          ) : showLink ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {existingPrUrl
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
                    href={url}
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
              {formError ? (
                <p className="text-sm text-destructive" role="alert">
                  {formError}
                </p>
              ) : null}
              {isPending ? (
                <p className="text-xs text-muted-foreground" role="status">
                  A pull request is already being created in the background.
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
                <Button type="submit" disabled={submitting || isPending}>
                  {submitting ? "Submitting…" : "Create PR"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
