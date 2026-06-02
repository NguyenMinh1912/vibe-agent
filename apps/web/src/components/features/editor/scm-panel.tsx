"use client";

import {
  Check,
  GitBranch,
  GitCommitHorizontal,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import {
  ApiClientError,
  getIssueCommitsRequest,
  getScmStatusRequest,
  scmCommitRequest,
  scmDiscardChangesRequest,
  scmStageFilesRequest,
  scmUnstageFilesRequest,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { IssueCommitDTO } from "@/lib/validations/issue-schema";
import type {
  ScmChangeDTO,
  ScmStatusDTO,
} from "@/lib/validations/scm-schema";

const POLL_INTERVAL_MS = 3000;

export type ScmFileSelection = {
  path: string;
  source: "staged" | "unstaged";
};

export type CommitSelection = {
  sha: string;
  shortSha: string;
  message: string;
};

type Props = {
  issueId: string;
  branch?: string;
  selection: ScmFileSelection | null;
  onSelectFile: (selection: ScmFileSelection) => void;
  commitSelection: CommitSelection | null;
  onSelectCommit: (commit: CommitSelection) => void;
};

export function ScmPanel({
  issueId,
  branch: initialBranch,
  selection,
  onSelectFile,
  commitSelection,
  onSelectCommit,
}: Props) {
  const [status, setStatus] = useState<ScmStatusDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [committing, setCommitting] = useState(false);
  const [pendingPaths, setPendingPaths] = useState<Set<string>>(new Set());
  // Bumped after a successful commit so the history section re-fetches.
  const [commitRefreshKey, setCommitRefreshKey] = useState(0);

  // Refs let us trigger an immediate refresh after mutations without
  // racing the poll cycle.
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      try {
        const next = await getScmStatusRequest(issueId);
        if (cancelledRef.current) return;
        setStatus(next);
        setError(null);
      } catch (err) {
        if (cancelledRef.current) return;
        setError(
          err instanceof ApiClientError ? err.message : "Failed to load status",
        );
      } finally {
        if (!cancelledRef.current) {
          setLoading(false);
          timer = setTimeout(tick, POLL_INTERVAL_MS);
        }
      }
    };
    refreshRef.current = tick;
    void tick();
    return () => {
      cancelledRef.current = true;
      if (timer) clearTimeout(timer);
    };
  }, [issueId]);

  const branch = status?.branch ?? initialBranch ?? null;
  const stagedCount = status?.staged.length ?? 0;
  const unstagedCount = (status?.unstaged.length ?? 0) + (status?.untracked.length ?? 0);

  const markPending = useCallback((paths: string[], pending: boolean) => {
    setPendingPaths((prev) => {
      const next = new Set(prev);
      for (const p of paths) {
        if (pending) next.add(p);
        else next.delete(p);
      }
      return next;
    });
  }, []);

  const runMutation = useCallback(
    async (paths: string[], action: () => Promise<void>) => {
      markPending(paths, true);
      try {
        await action();
        await refreshRef.current();
      } catch (err) {
        const msg =
          err instanceof ApiClientError ? err.message : "Operation failed";
        toast.error(msg);
      } finally {
        markPending(paths, false);
      }
    },
    [markPending],
  );

  const handleStage = useCallback(
    (paths: string[]) =>
      runMutation(paths, () => scmStageFilesRequest(issueId, paths)),
    [issueId, runMutation],
  );

  const handleUnstage = useCallback(
    (paths: string[]) =>
      runMutation(paths, () => scmUnstageFilesRequest(issueId, paths)),
    [issueId, runMutation],
  );

  const handleDiscard = useCallback(
    (change: ScmChangeDTO) => {
      const ok = window.confirm(
        `Discard changes to ${change.path}? This cannot be undone.`,
      );
      if (!ok) return;
      void runMutation([change.path], () =>
        scmDiscardChangesRequest(issueId, [change.path]),
      );
    },
    [issueId, runMutation],
  );

  const handleStageAll = useCallback(() => {
    if (!status) return;
    const all = [
      ...status.unstaged.map((c) => c.path),
      ...status.untracked.map((c) => c.path),
    ];
    if (all.length === 0) return;
    void handleStage(all);
  }, [handleStage, status]);

  const handleUnstageAll = useCallback(() => {
    if (!status) return;
    const all = status.staged.map((c) => c.path);
    if (all.length === 0) return;
    void handleUnstage(all);
  }, [handleUnstage, status]);

  const handleCommit = useCallback(async () => {
    if (committing) return;
    const trimmed = message.trim();
    if (!trimmed) {
      toast.error("Commit message is required");
      return;
    }
    if (stagedCount === 0) {
      toast.error("No staged changes to commit");
      return;
    }
    setCommitting(true);
    try {
      const result = await scmCommitRequest(issueId, trimmed);
      setMessage("");
      toast.success(
        result.sha
          ? `Committed ${result.sha.slice(0, 7)}`
          : "Committed",
      );
      setCommitRefreshKey((k) => k + 1);
      await refreshRef.current();
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : "Commit failed";
      toast.error(msg);
    } finally {
      setCommitting(false);
    }
  }, [committing, issueId, message, stagedCount]);

  const onMessageKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void handleCommit();
      }
    },
    [handleCommit],
  );

  // Combine modified+untracked into "Changes" group, mirroring VS Code.
  const changes = useMemo(() => {
    if (!status) return [];
    return [...status.unstaged, ...status.untracked];
  }, [status]);

  return (
    <div className="flex h-full min-h-0 flex-col text-[12px] text-foreground">
      {branch ? (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-3 py-2 text-[11px] text-muted-foreground">
          <GitBranch className="size-3.5 shrink-0" />
          <span className="truncate font-mono">{branch}</span>
          {status && (status.ahead > 0 || status.behind > 0) ? (
            <span className="ml-auto font-mono text-muted-foreground">
              {status.ahead > 0 ? `↑${status.ahead}` : ""}
              {status.behind > 0 ? `↓${status.behind}` : ""}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="shrink-0 border-b border-border p-2">
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={onMessageKeyDown}
          placeholder="Message (Ctrl+Enter to commit)"
          rows={2}
          className={cn(
            "w-full resize-none rounded-sm border border-input bg-background px-2 py-1.5 text-[12px] text-foreground",
            "placeholder:text-muted-foreground focus:border-ring focus:outline-none",
          )}
        />
        <button
          type="button"
          onClick={handleCommit}
          disabled={committing || stagedCount === 0 || !message.trim()}
          className={cn(
            "mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-sm px-2 py-1.5 text-[12px] font-medium transition-colors",
            "bg-primary text-primary-foreground hover:bg-primary/90",
            "disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground",
          )}
          title={
            stagedCount === 0
              ? "Stage changes first"
              : "Commit staged changes (Ctrl+Enter)"
          }
        >
          {committing ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Check className="size-3.5" />
          )}
          Commit
          {stagedCount > 0 ? ` (${stagedCount})` : ""}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading && !status ? (
          <div className="flex items-center justify-center gap-2 px-3 py-4 text-[11px] text-muted-foreground">
            <Loader2 className="size-3 animate-spin" />
            Loading…
          </div>
        ) : error ? (
          <div className="px-3 py-3 text-[11px] text-destructive">{error}</div>
        ) : !status || (stagedCount === 0 && unstagedCount === 0) ? (
          <div className="px-3 py-4 text-[11px] text-muted-foreground">
            No changes detected.
          </div>
        ) : (
          <>
            {stagedCount > 0 ? (
              <ChangeGroup
                title="Staged Changes"
                count={stagedCount}
                onAction={handleUnstageAll}
                actionIcon={<Minus className="size-3.5" />}
                actionLabel="Unstage all"
                changes={status!.staged}
                source="staged"
                selection={selection}
                pendingPaths={pendingPaths}
                onSelect={onSelectFile}
                onItemAction={(c) => handleUnstage([c.path])}
                itemActionIcon={<Minus className="size-3.5" />}
                itemActionTitle="Unstage"
                showDiscard={false}
                onDiscard={handleDiscard}
              />
            ) : null}
            {unstagedCount > 0 ? (
              <ChangeGroup
                title="Changes"
                count={unstagedCount}
                onAction={handleStageAll}
                actionIcon={<Plus className="size-3.5" />}
                actionLabel="Stage all"
                changes={changes}
                source="unstaged"
                selection={selection}
                pendingPaths={pendingPaths}
                onSelect={onSelectFile}
                onItemAction={(c) => handleStage([c.path])}
                itemActionIcon={<Plus className="size-3.5" />}
                itemActionTitle="Stage"
                showDiscard
                onDiscard={handleDiscard}
              />
            ) : null}
          </>
        )}
        <CommitHistorySection
          issueId={issueId}
          refreshKey={commitRefreshKey}
          selectedSha={commitSelection?.sha ?? null}
          onSelectCommit={onSelectCommit}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Commit history (git tree)
// ---------------------------------------------------------------------------

type CommitHistoryProps = {
  issueId: string;
  refreshKey: number;
  selectedSha: string | null;
  onSelectCommit: (commit: CommitSelection) => void;
};

function CommitHistorySection({
  issueId,
  refreshKey,
  selectedSha,
  onSelectCommit,
}: CommitHistoryProps) {
  const [commits, setCommits] = useState<IssueCommitDTO[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // History only changes when a commit is created, so we fetch on mount and
  // whenever `refreshKey` is bumped (after an in-panel commit) rather than
  // polling like the working-tree status. `loading` starts true and we never
  // flip it back on for refetches — the existing list stays put and updates in
  // place once the new fetch resolves (avoids a synchronous setState here).
  useEffect(() => {
    let cancelled = false;
    getIssueCommitsRequest(issueId)
      .then((res) => {
        if (cancelled) return;
        setCommits(res.commits);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to load commits",
        );
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [issueId, refreshKey]);

  const count = commits?.length ?? 0;

  return (
    <div className="border-b border-border last:border-b-0">
      <div className="flex items-center justify-between px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-foreground">
        <span className="flex items-center gap-2">
          Commits
          {count > 0 ? (
            <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-mono normal-case tracking-normal text-muted-foreground">
              {count}
            </span>
          ) : null}
        </span>
      </div>
      {error ? (
        <div className="px-3 py-2 text-[11px] text-destructive">{error}</div>
      ) : loading && commits === null ? (
        <div className="flex items-center gap-2 px-3 py-2 text-[11px] text-muted-foreground">
          <Loader2 className="size-3 animate-spin" />
          Loading…
        </div>
      ) : count === 0 ? (
        <div className="px-3 py-2 text-[11px] text-muted-foreground">
          No commits yet.
        </div>
      ) : (
        <ul>
          {commits!.map((commit) => (
            <CommitRow
              key={commit.sha}
              commit={commit}
              selected={commit.sha === selectedSha}
              onSelect={onSelectCommit}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

type CommitRowProps = {
  commit: IssueCommitDTO;
  selected: boolean;
  onSelect: (commit: CommitSelection) => void;
};

function CommitRow({ commit, selected, onSelect }: CommitRowProps) {
  const handleSelect = () =>
    onSelect({
      sha: commit.sha,
      shortSha: commit.shortSha,
      message: commit.message,
    });
  return (
    <li
      className={cn(
        "group flex cursor-pointer items-start gap-2 px-3 py-1.5 hover:bg-accent/60",
        selected && "bg-accent text-accent-foreground hover:bg-accent",
      )}
      onClick={handleSelect}
      role="button"
      tabIndex={0}
      title={commit.message}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleSelect();
        }
      }}
    >
      <GitCommitHorizontal className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-1.5">
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
            {commit.shortSha}
          </span>
          <span className="truncate text-[12px] font-medium">
            {commit.message}
          </span>
        </span>
        <span className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
          <span className="truncate">{commit.author}</span>
          <span className="shrink-0">·</span>
          <span className="shrink-0">
            {formatRelativeTime(commit.timestamp)}
          </span>
        </span>
      </span>
    </li>
  );
}

function formatRelativeTime(iso: string): string {
  try {
    const ms = Date.now() - new Date(iso).getTime();
    const secs = Math.floor(ms / 1000);
    if (secs < 60) return "just now";
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo`;
    return `${Math.floor(months / 12)}y`;
  } catch {
    return "";
  }
}

type GroupProps = {
  title: string;
  count: number;
  onAction: () => void;
  actionIcon: React.ReactNode;
  actionLabel: string;
  changes: ScmChangeDTO[];
  source: "staged" | "unstaged";
  selection: ScmFileSelection | null;
  pendingPaths: Set<string>;
  onSelect: (sel: ScmFileSelection) => void;
  onItemAction: (change: ScmChangeDTO) => void;
  itemActionIcon: React.ReactNode;
  itemActionTitle: string;
  showDiscard: boolean;
  onDiscard: (change: ScmChangeDTO) => void;
};

function ChangeGroup({
  title,
  count,
  onAction,
  actionIcon,
  actionLabel,
  changes,
  source,
  selection,
  pendingPaths,
  onSelect,
  onItemAction,
  itemActionIcon,
  itemActionTitle,
  showDiscard,
  onDiscard,
}: GroupProps) {
  return (
    <div className="border-b border-border last:border-b-0">
      <div className="flex items-center justify-between px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-foreground">
        <span className="flex items-center gap-2">
          {title}
          <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-mono normal-case tracking-normal text-muted-foreground">
            {count}
          </span>
        </span>
        <button
          type="button"
          onClick={onAction}
          title={actionLabel}
          aria-label={actionLabel}
          className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          {actionIcon}
        </button>
      </div>
      <ul>
        {changes.map((change) => (
          <ChangeRow
            key={`${source}:${change.path}`}
            change={change}
            source={source}
            selected={
              selection?.source === source && selection.path === change.path
            }
            pending={pendingPaths.has(change.path)}
            onSelect={onSelect}
            onItemAction={onItemAction}
            itemActionIcon={itemActionIcon}
            itemActionTitle={itemActionTitle}
            showDiscard={showDiscard}
            onDiscard={onDiscard}
          />
        ))}
      </ul>
    </div>
  );
}

type RowProps = {
  change: ScmChangeDTO;
  source: "staged" | "unstaged";
  selected: boolean;
  pending: boolean;
  onSelect: (sel: ScmFileSelection) => void;
  onItemAction: (change: ScmChangeDTO) => void;
  itemActionIcon: React.ReactNode;
  itemActionTitle: string;
  showDiscard: boolean;
  onDiscard: (change: ScmChangeDTO) => void;
};

function ChangeRow({
  change,
  source,
  selected,
  pending,
  onSelect,
  onItemAction,
  itemActionIcon,
  itemActionTitle,
  showDiscard,
  onDiscard,
}: RowProps) {
  const name = basename(change.path);
  const dir = dirname(change.path);
  const handleClick = () => onSelect({ path: change.path, source });
  return (
    <li
      className={cn(
        "group flex cursor-pointer items-center gap-1.5 px-3 py-1 hover:bg-accent/60",
        selected && "bg-accent text-accent-foreground hover:bg-accent",
      )}
      onClick={handleClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleClick();
        }
      }}
    >
      <StatusGlyph status={change.status} />
      <span className="min-w-0 flex-1 truncate text-[12px]">
        <span className={cn(statusTextColor(change.status))}>{name}</span>
        {dir ? (
          <span className="ml-2 truncate text-[11px] text-muted-foreground">
            {dir}
          </span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100">
        {pending ? (
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        ) : (
          <>
            {showDiscard ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDiscard(change);
                }}
                title="Discard changes"
                aria-label="Discard changes"
                className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <RotateCcw className="size-3.5" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onItemAction(change);
              }}
              title={itemActionTitle}
              aria-label={itemActionTitle}
              className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              {itemActionIcon}
            </button>
          </>
        )}
      </span>
      <span
        className={cn(
          "shrink-0 font-mono text-[11px]",
          statusBadgeColor(change.status),
        )}
        title={change.status}
      >
        {statusLetter(change.status)}
      </span>
    </li>
  );
}

function StatusGlyph({ status }: { status: ScmChangeDTO["status"] }) {
  return (
    <span
      className={cn("size-1.5 shrink-0 rounded-full", statusDotColor(status))}
      aria-hidden
    />
  );
}

function basename(p: string): string {
  const idx = p.lastIndexOf("/");
  return idx === -1 ? p : p.slice(idx + 1);
}

function dirname(p: string): string {
  const idx = p.lastIndexOf("/");
  return idx === -1 ? "" : p.slice(0, idx);
}

function statusLetter(status: ScmChangeDTO["status"]): string {
  switch (status) {
    case "added":
      return "A";
    case "modified":
      return "M";
    case "deleted":
      return "D";
    case "renamed":
      return "R";
    case "copied":
      return "C";
    case "type-changed":
      return "T";
    case "untracked":
      return "U";
    case "conflicted":
      return "!";
  }
}

// Colors mirror VS Code's SCM palette but resolve through theme tokens so
// they adapt to whichever theme the user has selected.
function statusBadgeColor(status: ScmChangeDTO["status"]): string {
  switch (status) {
    case "added":
    case "untracked":
      return "text-success";
    case "modified":
      return "text-warning";
    case "deleted":
      return "text-destructive";
    case "renamed":
    case "copied":
      return "text-info";
    case "conflicted":
      return "text-destructive";
    case "type-changed":
      return "text-primary";
  }
}

function statusTextColor(status: ScmChangeDTO["status"]): string {
  switch (status) {
    case "deleted":
      return "text-destructive line-through";
    case "untracked":
      return "text-success";
    case "conflicted":
      return "text-destructive";
    default:
      return "text-foreground";
  }
}

function statusDotColor(status: ScmChangeDTO["status"]): string {
  switch (status) {
    case "added":
    case "untracked":
      return "bg-success";
    case "modified":
      return "bg-warning";
    case "deleted":
    case "conflicted":
      return "bg-destructive";
    case "renamed":
    case "copied":
      return "bg-info";
    case "type-changed":
      return "bg-primary";
  }
}
