"use client";

import { ChevronLeft, ChevronRight, GitCommitHorizontal, ListTree, Loader2 } from "lucide-react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-is-mobile";
import {
  ApiClientError,
  getIssueCommitsRequest,
  getIssueDiffRequest,
} from "@/lib/api-client";
import type {
  IssueCommitDTO,
  IssueDiffDTO,
  IssueDiffFileDTO,
} from "@/lib/validations/issue-schema";

import { CommitList } from "./commit-list";
import { DiffFileBlock } from "./diff-file-block";
import { FileTree } from "./file-tree";

const POLL_INTERVAL_MS = 2000;
const EMPTY_FILES: IssueDiffFileDTO[] = [];
const EMPTY_COMMITS: IssueCommitDTO[] = [];

type Props = {
  issueId: string;
};

export function GitDiffContent({ issueId }: Props) {
  const isMobile = useIsMobile();

  // ---- Diff state --------------------------------------------------------
  const [diff, setDiff] = useState<IssueDiffDTO | null>(null);
  const [diffLoading, setDiffLoading] = useState(true);
  const [diffError, setDiffError] = useState<string | null>(null);

  // ---- Commit state ------------------------------------------------------
  const [commits, setCommits] = useState<IssueCommitDTO[]>(EMPTY_COMMITS);
  const [commitsLoading, setCommitsLoading] = useState(true);
  const [commitsError, setCommitsError] = useState<string | null>(null);
  const [selectedShas, setSelectedShas] = useState<string[]>([]);

  // ---- File selection state ----------------------------------------------
  const [pinnedPath, setPinnedPath] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"commits" | "files" | "diff">("diff");
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);

  const desktopScrollRef = useRef<HTMLDivElement | null>(null);
  const desktopFileRefs = useRef(new Map<string, HTMLDivElement>());
  const mobileScrollRef = useRef<HTMLDivElement | null>(null);

  // ---- Fetch commits once on mount --------------------------------------
  const fetchCommits = useCallback(async () => {
    setCommitsLoading(true);
    setCommitsError(null);
    try {
      const result = await getIssueCommitsRequest(issueId);
      setCommits(result.commits);
    } catch (err) {
      setCommitsError(
        err instanceof ApiClientError ? err.message : "Failed to load commits",
      );
    } finally {
      setCommitsLoading(false);
    }
  }, [issueId]);

  useEffect(() => {
    void fetchCommits();
  }, [fetchCommits]);

  // ---- Poll diff (suspend poll when commits are selected) ---------------
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function tick() {
      try {
        const next = await getIssueDiffRequest(
          issueId,
          selectedShas.length > 0 ? selectedShas : undefined,
        );
        if (cancelled) return;
        setDiff((prev) => mergeDiff(prev, next));
        setDiffError(null);
      } catch (err) {
        if (cancelled) return;
        setDiffError(
          err instanceof ApiClientError ? err.message : "Failed to load diff",
        );
      } finally {
        if (!cancelled) {
          setDiffLoading(false);
          // When commits are selected the diff is static — no need to poll.
          if (selectedShas.length === 0) {
            timer = setTimeout(tick, POLL_INTERVAL_MS);
          }
        }
      }
    }

    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [issueId, selectedShas]);

  // ---- Derived values ---------------------------------------------------
  const files = diff?.files ?? EMPTY_FILES;

  const selectedIndex = useMemo(() => {
    if (files.length === 0) return -1;
    if (!pinnedPath) return 0;
    const idx = files.findIndex((f) => f.path === pinnedPath);
    return idx >= 0 ? idx : 0;
  }, [files, pinnedPath]);

  const selectedFile = selectedIndex >= 0 ? files[selectedIndex] : null;
  const selectedPath = selectedFile?.path ?? null;

  useEffect(() => {
    if (mobileScrollRef.current) {
      mobileScrollRef.current.scrollTop = 0;
    }
  }, [selectedPath]);

  const totals = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const f of files) {
      added += f.additions;
      removed += f.deletions;
    }
    return { added, removed };
  }, [files]);

  // ---- Commit selection -------------------------------------------------
  const handleToggleCommit = useCallback((sha: string) => {
    setSelectedShas((prev) =>
      prev.includes(sha) ? prev.filter((s) => s !== sha) : [...prev, sha],
    );
    setDiffLoading(true);
    setPinnedPath(null);
  }, []);

  const handleClearCommits = useCallback(() => {
    setSelectedShas([]);
    setDiffLoading(true);
    setPinnedPath(null);
  }, []);

  // ---- File selection ---------------------------------------------------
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

  const fileName = selectedFile
    ? selectedFile.path.split("/").pop() ?? selectedFile.path
    : null;

  // ===== MOBILE LAYOUT ==================================================
  if (isMobile) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {/* Mobile top bar */}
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

        {(diffLoading || diffError) && (
          <div className="flex shrink-0 items-center gap-2 px-3 py-1 text-[11px] text-muted-foreground">
            {diffLoading ? <Loader2 className="size-3 animate-spin" /> : null}
            {diffError ? (
              <span className="text-destructive" role="alert">
                {diffError}
              </span>
            ) : null}
          </div>
        )}

        {diffLoading && !diff ? (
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
            {/* File picker sheet — extended with Commits tab */}
            <Sheet open={mobileTreeOpen} onOpenChange={setMobileTreeOpen}>
              <SheetContent
                side="left"
                className="flex w-[85vw] max-w-[360px] flex-col p-0"
              >
                <Tabs
                  defaultValue="files"
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <div className="shrink-0 border-b border-border/60 px-3 py-2">
                    <SheetTitle className="sr-only">Navigation</SheetTitle>
                    <TabsList className="w-full">
                      <TabsTrigger value="commits" className="flex-1 text-xs">
                        <GitCommitHorizontal className="mr-1 size-3" />
                        Commits
                        {selectedShas.length > 0 ? (
                          <span className="ml-1 rounded-full bg-primary px-1 text-[9px] text-primary-foreground">
                            {selectedShas.length}
                          </span>
                        ) : null}
                      </TabsTrigger>
                      <TabsTrigger value="files" className="flex-1 text-xs">
                        <ListTree className="mr-1 size-3" />
                        Files
                        {files.length > 0 ? (
                          <span className="ml-1 text-[9px] text-muted-foreground">
                            {files.length}
                          </span>
                        ) : null}
                      </TabsTrigger>
                    </TabsList>
                  </div>
                  <TabsContent
                    value="commits"
                    className="min-h-0 flex-1 overflow-hidden"
                  >
                    <CommitList
                      commits={commits}
                      selectedShas={selectedShas}
                      loading={commitsLoading}
                      error={commitsError}
                      onToggle={handleToggleCommit}
                      onClearAll={handleClearCommits}
                      onRetry={fetchCommits}
                    />
                  </TabsContent>
                  <TabsContent
                    value="files"
                    className="min-h-0 flex-1 overflow-y-auto px-1 py-2"
                  >
                    <div className="shrink-0 px-1 pb-1 text-xs font-medium text-muted-foreground">
                      Files
                      <span className="ml-1.5 font-mono">
                        <span className="text-[color:var(--success)]">+{totals.added}</span>
                        <span className="ml-1 text-destructive">−{totals.removed}</span>
                      </span>
                    </div>
                    <FileTree
                      files={files}
                      selectedPath={selectedPath}
                      onSelect={handleSelect}
                    />
                  </TabsContent>
                </Tabs>
              </SheetContent>
            </Sheet>
          </div>
        )}
      </div>
    );
  }

  // ===== DESKTOP LAYOUT: 3 columns ======================================
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Stats bar */}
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
          {selectedShas.length > 0 ? (
            <span className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
              <GitCommitHorizontal className="size-3" />
              {selectedShas.length} commit{selectedShas.length === 1 ? "" : "s"} selected
              <button
                type="button"
                onClick={handleClearCommits}
                className="ml-0.5 text-primary/70 hover:text-primary"
                aria-label="Clear commit selection"
              >
                ✕
              </button>
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {diffLoading ? <Loader2 className="size-3 animate-spin" /> : null}
          {diffError ? (
            <span className="text-destructive" role="alert">
              {diffError}
            </span>
          ) : null}
        </div>
      </div>

      {diffLoading && !diff ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin" />
          Loading diff…
        </div>
      ) : (
        <ResizablePanelGroup
          direction="horizontal"
          autoSaveId="git-diff-modal-3col"
          className="min-h-0 flex-1"
        >
          {/* Column 1 — Commits */}
          <ResizablePanel
            id="git-diff-commits"
            order={1}
            defaultSize={22}
            minSize={15}
            maxSize={40}
            className="!overflow-hidden"
          >
            <div className="h-full min-h-0 border-r border-border/60">
              <CommitList
                commits={commits}
                selectedShas={selectedShas}
                loading={commitsLoading}
                error={commitsError}
                onToggle={handleToggleCommit}
                onClearAll={handleClearCommits}
                onRetry={fetchCommits}
              />
            </div>
          </ResizablePanel>

          <ResizableHandle />

          {/* Column 2 — File Tree */}
          <ResizablePanel
            id="git-diff-tree"
            order={2}
            defaultSize={22}
            minSize={12}
            maxSize={40}
            className="!overflow-hidden"
          >
            <div className="flex h-full min-h-0 flex-col border-r border-border/60">
              <div className="shrink-0 px-2 py-1.5">
                <span className="text-xs font-medium text-foreground">
                  Files
                  {files.length > 0 ? (
                    <span className="ml-1.5 rounded bg-muted px-1 text-[10px] tabular-nums text-muted-foreground">
                      {files.length}
                    </span>
                  ) : null}
                </span>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-2">
                <FileTree
                  files={files}
                  selectedPath={selectedPath}
                  onSelect={handleSelect}
                />
              </div>
            </div>
          </ResizablePanel>

          <ResizableHandle />

          {/* Column 3 — Diff Viewer */}
          <ResizablePanel
            id="git-diff-viewer"
            order={3}
            defaultSize={56}
            minSize={30}
            className="!overflow-hidden"
          >
            <div
              ref={desktopScrollRef}
              className="h-full min-h-0 space-y-4 overflow-y-auto p-4"
            >
              {files.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  {selectedShas.length > 0
                    ? "No file changes in selected commits."
                    : "No changes in this worktree."}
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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
