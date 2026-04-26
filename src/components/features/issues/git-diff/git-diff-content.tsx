"use client";

import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { ApiClientError, getSessionDiffRequest } from "@/lib/api-client";
import type {
  SessionDiffDTO,
  SessionDiffFileDTO,
} from "@/lib/validations/session-schema";

import { DiffFileBlock } from "./diff-file-block";
import { FileTree } from "./file-tree";

const POLL_INTERVAL_MS = 2000;
const EMPTY_FILES: SessionDiffFileDTO[] = [];

type Props = {
  sessionId: string;
};

export function GitDiffContent({ sessionId }: Props) {
  const [diff, setDiff] = useState<SessionDiffDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // User-pinned selection. The effective `selectedPath` derived below
  // falls back to the first file when the pinned one is absent — which
  // happens e.g. while the diff is loading or the file disappeared between
  // poll cycles.
  const [pinnedPath, setPinnedPath] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileRefs = useRef(new Map<string, HTMLDivElement>());

  // Polls every 2s while mounted. We only call `setDiff` when the payload
  // actually differs (per-file shallow check) so unchanged file blocks don't
  // re-render and the user's scroll position / selection stays put.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function tick() {
      try {
        const next = await getSessionDiffRequest(sessionId);
        if (cancelled) return;
        setDiff((prev) => mergeDiff(prev, next));
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError ? err.message : "Failed to load diff",
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
          timer = setTimeout(tick, POLL_INTERVAL_MS);
        }
      }
    }
    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [sessionId]);

  const files = diff?.files ?? EMPTY_FILES;

  const selectedPath = useMemo(() => {
    if (files.length === 0) return null;
    if (pinnedPath && files.some((f) => f.path === pinnedPath)) {
      return pinnedPath;
    }
    return files[0].path;
  }, [files, pinnedPath]);

  const scrollToFile = useCallback((path: string) => {
    const container = scrollRef.current;
    const el = fileRefs.current.get(path);
    if (!container || !el) return;
    const top = el.offsetTop - container.offsetTop - 8;
    container.scrollTo({ top, behavior: "smooth" });
  }, []);

  const handleSelect = useCallback(
    (path: string) => {
      setPinnedPath(path);
      scrollToFile(path);
    },
    [scrollToFile],
  );

  const setFileRef = useCallback(
    (path: string) => (el: HTMLDivElement | null) => {
      if (el) fileRefs.current.set(path, el);
      else fileRefs.current.delete(path);
    },
    [],
  );

  const totals = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const f of files) {
      added += f.additions;
      removed += f.deletions;
    }
    return { added, removed };
  }, [files]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-3">
          <span>
            {files.length} file{files.length === 1 ? "" : "s"} changed
          </span>
          <span className="font-mono">
            <span className="text-[color:var(--success)]">+{totals.added}</span>
            <span className="ml-2 text-destructive">−{totals.removed}</span>
          </span>
          {diff?.baseRef ? (
            <span className="hidden font-mono text-[11px] sm:inline">
              vs {diff.baseRef.slice(0, 7)}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {loading ? <Loader2 className="size-3 animate-spin" /> : null}
          {error ? (
            <span className="text-destructive" role="alert">
              {error}
            </span>
          ) : null}
        </div>
      </div>

      {loading && !diff ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin" />
          Loading diff…
        </div>
      ) : (
        <ResizablePanelGroup
          direction="horizontal"
          autoSaveId="git-diff-modal"
          className="min-h-0 flex-1"
        >
          <ResizablePanel
            id="git-diff-tree"
            order={1}
            defaultSize={26}
            minSize={15}
            maxSize={50}
            className="!overflow-hidden"
          >
            <div className="h-full min-h-0 overflow-y-auto border-r border-border/60 px-1 py-2">
              <FileTree
                files={files}
                selectedPath={selectedPath}
                onSelect={handleSelect}
              />
            </div>
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel
            id="git-diff-viewer"
            order={2}
            defaultSize={74}
            minSize={30}
            className="!overflow-hidden"
          >
            <div
              ref={scrollRef}
              className="h-full min-h-0 space-y-4 overflow-y-auto p-4"
            >
              {files.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  No changes in this worktree.
                </div>
              ) : (
                files.map((file) => (
                  <DiffFileBlock
                    key={file.path}
                    ref={setFileRef(file.path)}
                    file={file}
                  />
                ))
              )}
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      )}
    </div>
  );
}

// Reuse previous file objects when nothing about that file changed, so
// React.memo on DiffFileBlock can short-circuit and avoid jitter.
function mergeDiff(
  prev: SessionDiffDTO | null,
  next: SessionDiffDTO,
): SessionDiffDTO {
  if (!prev) return next;
  const prevByPath = new Map(prev.files.map((f) => [f.path, f]));
  let identical = prev.files.length === next.files.length;
  const merged: SessionDiffFileDTO[] = next.files.map((file, idx) => {
    const old = prevByPath.get(file.path);
    if (
      old &&
      old.patch === file.patch &&
      old.status === file.status &&
      old.additions === file.additions &&
      old.deletions === file.deletions &&
      old.isBinary === file.isBinary &&
      old.oldPath === file.oldPath
    ) {
      if (prev.files[idx] !== old) identical = false;
      return old;
    }
    identical = false;
    return file;
  });
  if (identical && prev.baseRef === next.baseRef) return prev;
  return { baseRef: next.baseRef, files: merged };
}
