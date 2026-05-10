"use client";
import { ChevronLeft, ChevronRight, ListTree, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { ApiClientError, getIssueDiffRequest } from "@/lib/api-client";
import type {
  IssueDiffDTO,
  IssueDiffFileDTO,
} from "@/lib/validations/issue-schema";

import { DiffFileBlock } from "./diff-file-block";
import { FileTree } from "./file-tree";

const POLL_INTERVAL_MS = 2000;
const EMPTY_FILES: IssueDiffFileDTO[] = [];

type Props = {
  issueId: string;
};

export function GitDiffContent({ issueId }: Props) {
  const isMobile = useIsMobile();
  const [diff, setDiff] = useState<IssueDiffDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // User-pinned selection. The effective `selectedPath` derived below
  // falls back to the first file when the pinned one is absent — which
  // happens e.g. while the diff is loading or the file disappeared between
  // poll cycles.
  const [pinnedPath, setPinnedPath] = useState<string | null>(null);
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);

  // Desktop keeps every file rendered in one scrollable pane; we hold a ref
  // map so the file tree can scroll the right block into view.
  const desktopScrollRef = useRef<HTMLDivElement | null>(null);
  const desktopFileRefs = useRef(new Map<string, HTMLDivElement>());
  // Mobile renders one file at a time. The scroll container resets on file
  // change so the user always lands at the top of the new diff.
  const mobileScrollRef = useRef<HTMLDivElement | null>(null);

  // Polls every 2s while mounted. We only call `setDiff` when the payload
  // actually differs (per-file shallow check) so unchanged file blocks don't
  // re-render and the user's scroll position / selection stays put.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function tick() {
      try {
        const next = await getIssueDiffRequest(issueId);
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
  }, [issueId]);

  const files = diff?.files ?? EMPTY_FILES;

  const selectedIndex = useMemo(() => {
    if (files.length === 0) return -1;
    if (!pinnedPath) return 0;
    const idx = files.findIndex((f) => f.path === pinnedPath);
    return idx >= 0 ? idx : 0;
  }, [files, pinnedPath]);

  const selectedFile = selectedIndex >= 0 ? files[selectedIndex] : null;
  const selectedPath = selectedFile?.path ?? null;

  // Reset the mobile scroll container whenever the selected file changes so
  // the user starts at the top of the new diff instead of inheriting the
  // previous file's scroll position.
  useEffect(() => {
    if (mobileScrollRef.current) {
      mobileScrollRef.current.scrollTop = 0;
    }
  }, [selectedPath]);

  const scrollDesktopToFile = useCallback((path: string) => {
    const container = desktopScrollRef.current;
    const el = desktopFileRefs.current.get(path);
    if (!container || !el) return;
    const top = el.offsetTop - container.offsetTop - 8;
    container.scrollTo({ top, behavior: "smooth" });
  }, []);

  const handleSelect = useCallback(
    (path: string) => {
      setPinnedPath(path);
      setMobileTreeOpen(false);
      scrollDesktopToFile(path);
    },
    [scrollDesktopToFile],
  );

  const handlePrev = useCallback(() => {
    if (selectedIndex <= 0) return;
    const prev = files[selectedIndex - 1];
    if (prev) setPinnedPath(prev.path);
  }, [files, selectedIndex]);

  const handleNext = useCallback(() => {
    if (selectedIndex < 0 || selectedIndex >= files.length - 1) return;
    const next = files[selectedIndex + 1];
    if (next) setPinnedPath(next.path);
  }, [files, selectedIndex]);

  const setDesktopFileRef = useCallback(
    (path: string) => (el: HTMLDivElement | null) => {
      if (el) desktopFileRefs.current.set(path, el);
      else desktopFileRefs.current.delete(path);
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

  const fileName = selectedFile
    ? selectedFile.path.split("/").pop() ?? selectedFile.path
    : null;

  // Branch on a JS viewport hook so only one layout tree mounts. Toggling
  // both trees with `md:hidden` showed mobile + desktop chrome together on
  // some devices.
  if (isMobile) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-border/60 bg-muted/30 px-2 py-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0 gap-1.5 px-2 text-xs"
            onClick={() => setMobileTreeOpen(true)}
            disabled={files.length === 0}
          >
            <ListTree className="size-4" />
            Files
            {files.length > 0 ? (
              <span className="ml-0.5 rounded bg-muted px-1 text-[10px] font-medium tabular-nums text-muted-foreground">
                {files.length}
              </span>
            ) : null}
          </Button>
          <div className="flex min-w-0 flex-1 flex-col leading-tight">
            {selectedFile ? (
              <>
                <span
                  className="truncate font-mono text-[12px] text-foreground"
                  title={selectedFile.path}
                >
                  {fileName}
                </span>
                <span
                  className="truncate text-[10px] text-muted-foreground"
                  title={selectedFile.path}
                >
                  {selectedFile.path}
                </span>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">No files</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-8"
              onClick={handlePrev}
              disabled={selectedIndex <= 0}
              aria-label="Previous file"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="min-w-[2.5rem] text-center font-mono text-[10px] tabular-nums text-muted-foreground">
              {files.length === 0
                ? "0/0"
                : `${selectedIndex + 1}/${files.length}`}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-8"
              onClick={handleNext}
              disabled={selectedIndex < 0 || selectedIndex >= files.length - 1}
              aria-label="Next file"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>

        {(loading || error) && (
          <div className="flex shrink-0 items-center gap-2 px-3 py-1 text-[11px] text-muted-foreground">
            {loading ? <Loader2 className="size-3 animate-spin" /> : null}
            {error ? (
              <span className="text-destructive" role="alert">
                {error}
              </span>
            ) : null}
          </div>
        )}

        {loading && !diff ? (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" />
            Loading diff…
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div
              ref={mobileScrollRef}
              className="min-h-0 flex-1 overflow-y-auto p-3"
            >
              {selectedFile ? (
                <DiffFileBlock key={selectedFile.path} file={selectedFile} />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  No changes in this worktree.
                </div>
              )}
            </div>
            <Sheet open={mobileTreeOpen} onOpenChange={setMobileTreeOpen}>
              <SheetContent
                side="left"
                className="flex w-[85vw] max-w-[360px] flex-col p-0"
              >
                <div className="shrink-0 border-b border-border/60 px-3 py-2">
                  <SheetTitle className="text-sm">
                    Files
                    <span className="ml-2 font-mono text-[11px] font-normal text-muted-foreground">
                      <span className="text-[color:var(--success)]">
                        +{totals.added}
                      </span>
                      <span className="ml-2 text-destructive">
                        −{totals.removed}
                      </span>
                    </span>
                  </SheetTitle>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-1 py-2">
                  <FileTree
                    files={files}
                    selectedPath={selectedPath}
                    onSelect={handleSelect}
                  />
                </div>
              </SheetContent>
            </Sheet>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border/60 px-3 py-2 text-xs text-muted-foreground sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            {files.length} file{files.length === 1 ? "" : "s"} changed
          </span>
          <span className="font-mono">
            <span className="text-[color:var(--success)]">+{totals.added}</span>
            <span className="ml-2 text-destructive">−{totals.removed}</span>
          </span>
          {diff?.baseRef ? (
            <span className="font-mono text-[11px]">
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
              ref={desktopScrollRef}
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
                    ref={setDesktopFileRef(file.path)}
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
  prev: IssueDiffDTO | null,
  next: IssueDiffDTO,
): IssueDiffDTO {
  if (!prev) return next;
  const prevByPath = new Map(prev.files.map((f) => [f.path, f]));
  let identical = prev.files.length === next.files.length;
  const merged: IssueDiffFileDTO[] = next.files.map((file, idx) => {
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
