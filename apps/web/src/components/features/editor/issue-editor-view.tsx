"use client";

import {
  GitBranch,
  GitCommitHorizontal,
  Loader2,
  Save,
  TerminalSquare,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { CommitDiffViewer } from "@/components/features/editor/commit-diff-viewer";
import {
  type ActivityView,
  EditorActivityBar,
} from "@/components/features/editor/editor-activity-bar";
import {
  EditorTerminalPanel,
  type EditorTerminalTab,
} from "@/components/features/editor/editor-terminal-panel";
import { MonacoFileEditor } from "@/components/features/editor/monaco-file-editor";
import { ScmDiffViewer } from "@/components/features/editor/scm-diff-viewer";
import {
  type CommitSelection,
  ScmPanel,
  type ScmFileSelection,
} from "@/components/features/editor/scm-panel";
import { WorktreeFileTree } from "@/components/features/editor/worktree-file-tree";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import {
  ApiClientError,
  getWorktreeFileRequest,
  saveWorktreeFileRequest,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type {
  WorktreeEntryDTO,
  WorktreeFileContentDTO,
} from "@/lib/validations/editor-schema";

type Props = {
  issueId: string;
  branch?: string;
};

type LoadedFile = {
  path: string;
  original: string;
  isBinary: boolean;
  size: number;
};

function toLoadedFile(file: WorktreeFileContentDTO): LoadedFile {
  return {
    path: file.path,
    original: file.content,
    isBinary: file.isBinary,
    size: file.size,
  };
}

function basename(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx === -1 ? path : path.slice(idx + 1);
}

function detectLanguageLabel(path: string): string {
  const lower = path.toLowerCase();
  const base = lower.split("/").pop() ?? lower;
  if (base === "dockerfile") return "Dockerfile";
  const ext = base.includes(".") ? base.split(".").pop() ?? "" : "";
  const map: Record<string, string> = {
    ts: "TypeScript",
    tsx: "TypeScript JSX",
    js: "JavaScript",
    jsx: "JavaScript JSX",
    mjs: "JavaScript",
    cjs: "JavaScript",
    json: "JSON",
    md: "Markdown",
    mdx: "MDX",
    css: "CSS",
    scss: "SCSS",
    html: "HTML",
    yaml: "YAML",
    yml: "YAML",
    py: "Python",
    rs: "Rust",
    go: "Go",
    java: "Java",
    c: "C",
    cpp: "C++",
    rb: "Ruby",
    php: "PHP",
    sh: "Shell",
    sql: "SQL",
    toml: "TOML",
    xml: "XML",
  };
  return map[ext] ?? "Plain Text";
}

export function IssueEditorView({ issueId, branch }: Props) {
  const [activeView, setActiveView] = useState<ActivityView>("explorer");
  const [selected, setSelected] = useState<WorktreeEntryDTO | null>(null);
  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [draft, setDraft] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // When the SCM view is active and the user clicks a changed file, we
  // show its diff in the main pane instead of the editor. Cleared when
  // the user opens a file from the explorer or closes the diff tab.
  const [scmSelection, setScmSelection] = useState<ScmFileSelection | null>(
    null,
  );
  // When the user picks a commit from the SCM history, we show that commit's
  // full diff in the main pane (taking precedence over a file/SCM-diff tab).
  const [commitSelection, setCommitSelection] =
    useState<CommitSelection | null>(null);
  const [terminalOpen, setTerminalOpen] = useState(false);
  // Tabs are lifted here so terminals (and their xterm scrollback) survive
  // toggling the panel's visibility with Ctrl+`.
  const [terminalTabs, setTerminalTabs] = useState<EditorTerminalTab[]>([]);
  const [activeTerminalTabId, setActiveTerminalTabId] = useState<string | null>(
    null,
  );

  const dirty = !!loaded && !loaded.isBinary && draft !== loaded.original;

  const handleSelect = useCallback(
    async (entry: WorktreeEntryDTO) => {
      if (entry.kind !== "file") return;
      if (
        loaded &&
        dirty &&
        !window.confirm(
          `${loaded.path} has unsaved changes. Discard them and open ${entry.path}?`,
        )
      ) {
        return;
      }
      setScmSelection(null);
      setCommitSelection(null);
      setSelected(entry);
      setLoading(true);
      setError(null);
      try {
        const file = await getWorktreeFileRequest(issueId, entry.path);
        setLoaded(toLoadedFile(file));
        setDraft(file.content);
      } catch (err) {
        const message =
          err instanceof ApiClientError ? err.message : "Failed to load file";
        setError(message);
        setLoaded(null);
        setDraft("");
      } finally {
        setLoading(false);
      }
    },
    [dirty, issueId, loaded],
  );

  const handleSelectScmFile = useCallback((sel: ScmFileSelection) => {
    setCommitSelection(null);
    setScmSelection(sel);
  }, []);

  const handleCloseScmDiff = useCallback(() => {
    setScmSelection(null);
  }, []);

  const handleSelectCommit = useCallback((commit: CommitSelection) => {
    setScmSelection(null);
    setCommitSelection(commit);
  }, []);

  const handleCloseCommitDiff = useCallback(() => {
    setCommitSelection(null);
  }, []);

  const handleSave = useCallback(async () => {
    if (!loaded || loaded.isBinary || saving) return;
    setSaving(true);
    setError(null);
    try {
      const file = await saveWorktreeFileRequest(issueId, {
        path: loaded.path,
        content: draft,
      });
      setLoaded(toLoadedFile(file));
      setDraft(file.content);
      toast.success(`Saved ${file.path}`);
    } catch (err) {
      const message =
        err instanceof ApiClientError ? err.message : "Failed to save file";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }, [draft, issueId, loaded, saving]);

  const handleCloseTab = useCallback(() => {
    if (
      dirty &&
      loaded &&
      !window.confirm(`${loaded.path} has unsaved changes. Discard them?`)
    ) {
      return;
    }
    setSelected(null);
    setLoaded(null);
    setDraft("");
    setError(null);
  }, [dirty, loaded]);

  const toggleTerminal = useCallback(() => {
    setTerminalOpen((prev) => !prev);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        if (loaded && !loaded.isBinary) {
          event.preventDefault();
          void handleSave();
        }
        return;
      }
      // Ctrl+` (Cmd+` on macOS) toggles the integrated terminal, matching
      // VSCode's default. event.key is "`" with no shift modifier.
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key === "`"
      ) {
        event.preventDefault();
        toggleTerminal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave, loaded, toggleTerminal]);

  const lineCount = useMemo(
    () => (loaded && !loaded.isBinary ? draft.split("\n").length : 0),
    [draft, loaded],
  );

  const sidebarTitle = activeView === "explorer" ? "Explorer" : "Source Control";

  const workbench = (
    <div className="flex h-full min-h-0">
      <EditorActivityBar active={activeView} onSelect={setActiveView} />
      <ResizablePanelGroup direction="horizontal" className="min-h-0 flex-1">
        <ResizablePanel defaultSize={20} minSize={12} maxSize={40}>
          <div className="flex h-full flex-col border-r border-border bg-surface">
            <div className="flex h-8 shrink-0 items-center border-b border-border px-4 text-[11px] font-semibold uppercase tracking-wider text-foreground">
              {sidebarTitle}
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              {activeView === "explorer" ? (
                <div className="h-full overflow-y-auto py-1">
                  <WorktreeFileTree
                    issueId={issueId}
                    selectedPath={selected?.path ?? null}
                    onSelect={handleSelect}
                  />
                </div>
              ) : (
                <ScmPanel
                  issueId={issueId}
                  branch={branch}
                  selection={scmSelection}
                  onSelectFile={handleSelectScmFile}
                  commitSelection={commitSelection}
                  onSelectCommit={handleSelectCommit}
                />
              )}
            </div>
          </div>
        </ResizablePanel>
        <ResizableHandle className="w-px bg-border hover:bg-primary" />
        <ResizablePanel defaultSize={80} minSize={40}>
          <div className="flex h-full flex-col bg-background">
            {commitSelection ? (
              <CommitDiffTabBar
                commit={commitSelection}
                onClose={handleCloseCommitDiff}
              />
            ) : scmSelection ? (
              <ScmDiffTabBar
                selection={scmSelection}
                onClose={handleCloseScmDiff}
              />
            ) : (
              <EditorTabBar
                path={loaded?.path ?? null}
                dirty={dirty}
                saving={saving}
                onSave={handleSave}
                onClose={handleCloseTab}
              />
            )}
            <div className="min-h-0 flex-1 bg-background">
              {commitSelection ? (
                <CommitDiffViewer
                  key={commitSelection.sha}
                  issueId={issueId}
                  commit={commitSelection}
                />
              ) : scmSelection ? (
                <ScmDiffViewer
                  key={`${scmSelection.source}:${scmSelection.path}`}
                  issueId={issueId}
                  selection={scmSelection}
                />
              ) : loading ? (
                <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-3 animate-spin" />
                  Loading file…
                </div>
              ) : error ? (
                <div className="px-4 py-3 text-sm text-destructive">{error}</div>
              ) : !loaded ? (
                <EmptyState />
              ) : loaded.isBinary ? (
                <div className="px-4 py-3 text-sm text-muted-foreground">
                  {loaded.path} is a binary file or exceeds the editable size
                  limit.
                </div>
              ) : (
                <MonacoFileEditor
                  path={loaded.path}
                  value={draft}
                  onChange={setDraft}
                />
              )}
            </div>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {terminalOpen ? (
        <ResizablePanelGroup direction="vertical" className="min-h-0 flex-1">
          <ResizablePanel defaultSize={65} minSize={20}>
            {workbench}
          </ResizablePanel>
          <ResizableHandle className="h-px bg-border hover:bg-primary" />
          <ResizablePanel defaultSize={35} minSize={12}>
            <EditorTerminalPanel
              issueId={issueId}
              tabs={terminalTabs}
              activeTabId={activeTerminalTabId}
              onTabsChange={setTerminalTabs}
              onActiveTabChange={setActiveTerminalTabId}
              onClose={() => setTerminalOpen(false)}
            />
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : (
        <div className="min-h-0 flex-1">{workbench}</div>
      )}
      <StatusBar
        branch={branch}
        path={loaded?.path ?? null}
        dirty={dirty}
        saving={saving}
        lineCount={lineCount}
        terminalOpen={terminalOpen}
        onToggleTerminal={toggleTerminal}
      />
    </div>
  );
}

function EditorTabBar({
  path,
  dirty,
  saving,
  onSave,
  onClose,
}: {
  path: string | null;
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onClose: () => void;
}) {
  if (!path) {
    return (
      <div className="flex h-9 shrink-0 items-center border-b border-border bg-surface" />
    );
  }
  const name = basename(path);
  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-border bg-surface">
      <div className="group flex items-center gap-2 border-r border-border bg-background px-3 text-xs text-foreground">
        <span className="font-medium">{name}</span>
        {dirty ? (
          <span
            className="size-2 rounded-full bg-foreground"
            aria-label="Unsaved changes"
          />
        ) : null}
        <button
          type="button"
          onClick={onClose}
          className="ml-1 rounded p-0.5 text-muted-foreground opacity-60 transition-all hover:bg-accent hover:text-accent-foreground group-hover:opacity-100"
          title="Close"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <div className="flex flex-1 items-center justify-end gap-1 px-2">
        <button
          type="button"
          onClick={onSave}
          disabled={!dirty || saving}
          title="Save (Ctrl/Cmd+S)"
          className={cn(
            "inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition-colors",
            "bg-primary text-primary-foreground hover:bg-primary/90",
            "disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground",
          )}
        >
          {saving ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <Save className="size-3" />
          )}
          Save
        </button>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
      <div className="text-sm">Select a file from the Explorer to begin</div>
      <div className="font-mono text-[11px] text-muted-foreground/70">
        Ctrl/Cmd + S to save
      </div>
    </div>
  );
}

function ScmDiffTabBar({
  selection,
  onClose,
}: {
  selection: ScmFileSelection;
  onClose: () => void;
}) {
  const name = basename(selection.path);
  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-border bg-surface">
      <div className="group flex items-center gap-2 border-r border-border bg-background px-3 text-xs text-foreground">
        <span className="font-medium">{name}</span>
        <span className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
          {selection.source === "staged" ? "Staged" : "Diff"}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="ml-1 rounded p-0.5 text-muted-foreground opacity-60 transition-all hover:bg-accent hover:text-accent-foreground group-hover:opacity-100"
          title="Close"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

function CommitDiffTabBar({
  commit,
  onClose,
}: {
  commit: CommitSelection;
  onClose: () => void;
}) {
  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-border bg-surface">
      <div className="group flex items-center gap-2 border-r border-border bg-background px-3 text-xs text-foreground">
        <GitCommitHorizontal className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="font-mono text-[11px] text-muted-foreground">
          {commit.shortSha}
        </span>
        <span className="max-w-[24rem] truncate font-medium">
          {commit.message}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="ml-1 rounded p-0.5 text-muted-foreground opacity-60 transition-all hover:bg-accent hover:text-accent-foreground group-hover:opacity-100"
          title="Close"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

function StatusBar({
  branch,
  path,
  dirty,
  saving,
  lineCount,
  terminalOpen,
  onToggleTerminal,
}: {
  branch?: string;
  path: string | null;
  dirty: boolean;
  saving: boolean;
  lineCount: number;
  terminalOpen: boolean;
  onToggleTerminal: () => void;
}) {
  return (
    <div className="flex h-6 shrink-0 items-center justify-between border-t border-editor-statusbar bg-editor-statusbar px-2 text-[11px] text-editor-statusbar-foreground">
      <div className="flex items-center gap-3">
        {branch ? (
          <span className="inline-flex items-center gap-1">
            <GitBranch className="size-3" />
            {branch}
          </span>
        ) : null}
        {saving ? (
          <span className="inline-flex items-center gap-1">
            <Loader2 className="size-3 animate-spin" />
            Saving…
          </span>
        ) : dirty ? (
          <span>Modified</span>
        ) : path ? (
          <span>Saved</span>
        ) : null}
      </div>
      <div className="flex items-center gap-3">
        {path ? <span>{lineCount} lines</span> : null}
        {path ? <span>{detectLanguageLabel(path)}</span> : null}
        <span>UTF-8</span>
        <span>LF</span>
        <button
          type="button"
          onClick={onToggleTerminal}
          aria-pressed={terminalOpen}
          title="Toggle terminal (Ctrl+`)"
          className={cn(
            "inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-black/15 dark:hover:bg-white/15",
            terminalOpen && "bg-black/20 dark:bg-white/20",
          )}
        >
          <TerminalSquare className="size-3" />
          Terminal
        </button>
      </div>
    </div>
  );
}
