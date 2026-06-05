"use client";

import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  Loader2,
  Menu,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  ApiClientError,
  getProjectFileRequest,
  getProjectFileTreeRequest,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type {
  WorktreeEntryDTO,
  WorktreeFileContentDTO,
} from "@/lib/validations/editor-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { TiptapMarkdown } from "./tiptap-markdown";

const MARKDOWN_EXTENSIONS = [".md", ".markdown", ".mdx"];

function isMarkdown(name: string): boolean {
  const lower = name.toLowerCase();
  return MARKDOWN_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

type Props = {
  project: ProjectDTO;
};

export function LocalDocsWorkspace({ project }: Props) {
  const [selected, setSelected] = useState<WorktreeEntryDTO | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const handleSelect = useCallback((entry: WorktreeEntryDTO) => {
    setSelected(entry);
    setSidebarOpen(false);
  }, []);

  return (
    <div className="relative flex h-screen min-h-0 w-full overflow-hidden md:h-[calc(100vh-3rem)]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-border/60 bg-background transition-transform md:static md:z-auto md:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-11 items-center gap-2 border-b border-border/60 px-3">
          <FileText className="size-4 text-muted-foreground" />
          <span className="truncate text-sm font-medium">Local docs</span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto py-1">
          <LocalDocsTree
            projectId={project.id}
            selectedPath={selected?.path ?? null}
            onSelect={handleSelect}
          />
        </div>
      </aside>

      {selected ? (
        <LocalDocFileView
          key={selected.path}
          projectId={project.id}
          entry={selected}
          onMenuClick={() => setSidebarOpen(true)}
        />
      ) : (
        <EmptyState onMenuClick={() => setSidebarOpen(true)} />
      )}
    </div>
  );
}

function EmptyState({ onMenuClick }: { onMenuClick: () => void }) {
  return (
    <div className="flex flex-1 flex-col">
      <ViewHeader title="" onMenuClick={onMenuClick} />
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-muted">
          <FileText className="size-5 text-muted-foreground" />
        </div>
        <div>
          <p className="text-sm font-medium">No file selected</p>
          <p className="text-xs text-muted-foreground">
            Pick a documentation file on the left to preview it.
          </p>
        </div>
      </div>
    </div>
  );
}

function ViewHeader({
  title,
  onMenuClick,
}: {
  title: string;
  onMenuClick: () => void;
}) {
  return (
    <div className="flex h-11 items-center gap-2 border-b border-border/60 px-4">
      <button
        type="button"
        onClick={onMenuClick}
        className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
        aria-label="Open navigation"
      >
        <Menu className="size-4" />
      </button>
      {title ? (
        <span className="truncate font-mono text-xs text-muted-foreground">
          {title}
        </span>
      ) : null}
    </div>
  );
}

function LocalDocFileView({
  projectId,
  entry,
  onMenuClick,
}: {
  projectId: string;
  entry: WorktreeEntryDTO;
  onMenuClick: () => void;
}) {
  const [file, setFile] = useState<WorktreeFileContentDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset on path change before fetch
    setLoading(true);
    setError(null);
    getProjectFileRequest(projectId, entry.path)
      .then((res) => {
        if (!cancelled) setFile(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError ? err.message : "Failed to load file",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, entry.path]);

  return (
    <div className="flex flex-1 flex-col">
      <ViewHeader title={entry.path} onMenuClick={onMenuClick} />
      <div className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <div className="flex items-center gap-2 px-6 py-4 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" />
            Loading…
          </div>
        ) : error ? (
          <div className="px-6 py-4 text-sm text-destructive">{error}</div>
        ) : file?.isBinary ? (
          <div className="px-6 py-4 text-sm text-muted-foreground">
            Preview not available for this file.
          </div>
        ) : isMarkdown(entry.name) ? (
          <div className="mx-auto max-w-3xl px-6 py-6">
            <TiptapMarkdown content={file?.content ?? ""} />
          </div>
        ) : (
          <pre className="whitespace-pre-wrap break-words px-6 py-6 font-mono text-[13px] leading-relaxed text-foreground">
            {file?.content ?? ""}
          </pre>
        )}
      </div>
    </div>
  );
}

// ---- File tree --------------------------------------------------------

type DirState = {
  loading: boolean;
  error: string | null;
  entries: WorktreeEntryDTO[] | null;
  expanded: boolean;
};

function LocalDocsTree({
  projectId,
  selectedPath,
  onSelect,
}: {
  projectId: string;
  selectedPath: string | null;
  onSelect: (entry: WorktreeEntryDTO) => void;
}) {
  const [state, setState] = useState<Record<string, DirState>>({});

  const loadDir = useCallback(
    async (relPath: string) => {
      setState((prev) => ({
        ...prev,
        [relPath]: {
          loading: true,
          error: null,
          entries: prev[relPath]?.entries ?? null,
          expanded: prev[relPath]?.expanded ?? true,
        },
      }));
      try {
        const tree = await getProjectFileTreeRequest(
          projectId,
          relPath || undefined,
        );
        setState((prev) => ({
          ...prev,
          [relPath]: {
            loading: false,
            error: null,
            entries: tree.entries,
            expanded: prev[relPath]?.expanded ?? true,
          },
        }));
      } catch (err) {
        const message =
          err instanceof ApiClientError ? err.message : "Failed to load folder";
        setState((prev) => ({
          ...prev,
          [relPath]: {
            loading: false,
            error: message,
            entries: prev[relPath]?.entries ?? null,
            expanded: prev[relPath]?.expanded ?? true,
          },
        }));
      }
    },
    [projectId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void loadDir("");
  }, [loadDir]);

  const toggleDir = useCallback(
    (relPath: string) => {
      setState((prev) => {
        const cur = prev[relPath];
        if (!cur) {
          return {
            ...prev,
            [relPath]: {
              loading: true,
              error: null,
              entries: null,
              expanded: true,
            },
          };
        }
        return { ...prev, [relPath]: { ...cur, expanded: !cur.expanded } };
      });
      const cur = state[relPath];
      if (!cur || (cur.entries === null && !cur.loading)) {
        void loadDir(relPath);
      }
    },
    [loadDir, state],
  );

  const root = state[""];

  if (!root || (root.loading && root.entries === null)) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        Loading…
      </div>
    );
  }
  if (root.error) {
    return <div className="px-3 py-2 text-xs text-destructive">{root.error}</div>;
  }
  if ((root.entries ?? []).length === 0) {
    return (
      <div className="px-3 py-2 text-xs text-muted-foreground">
        No documentation files found.
      </div>
    );
  }

  return (
    <div className="text-[13px] text-foreground">
      {(root.entries ?? []).map((entry) => (
        <TreeRow
          key={entry.path}
          entry={entry}
          depth={0}
          state={state}
          selectedPath={selectedPath}
          onToggle={toggleDir}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

function TreeRow({
  entry,
  depth,
  state,
  selectedPath,
  onToggle,
  onSelect,
}: {
  entry: WorktreeEntryDTO;
  depth: number;
  state: Record<string, DirState>;
  selectedPath: string | null;
  onToggle: (path: string) => void;
  onSelect: (entry: WorktreeEntryDTO) => void;
}) {
  const indent = useMemo(() => ({ paddingLeft: depth * 12 + 6 }), [depth]);

  if (entry.kind === "directory") {
    const dir = state[entry.path];
    const expanded = dir?.expanded ?? false;
    return (
      <div>
        <button
          type="button"
          onClick={() => onToggle(entry.path)}
          className="flex h-[24px] w-full items-center gap-1 text-left text-foreground hover:bg-accent/60"
          style={indent}
          title={entry.path}
        >
          {expanded ? (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <Folder
            className="size-3.5 shrink-0 text-muted-foreground"
            fill={expanded ? "currentColor" : "none"}
          />
          <span className="truncate">{entry.name}</span>
          {dir?.loading ? (
            <Loader2 className="size-3 animate-spin text-muted-foreground" />
          ) : null}
        </button>
        {expanded && dir?.entries
          ? dir.entries.map((child) => (
              <TreeRow
                key={child.path}
                entry={child}
                depth={depth + 1}
                state={state}
                selectedPath={selectedPath}
                onToggle={onToggle}
                onSelect={onSelect}
              />
            ))
          : null}
        {expanded && dir?.error ? (
          <div
            className="py-0.5 text-[11px] text-destructive"
            style={{ paddingLeft: (depth + 1) * 12 + 18 }}
          >
            {dir.error}
          </div>
        ) : null}
      </div>
    );
  }

  const isSelected = selectedPath === entry.path;
  return (
    <button
      type="button"
      onClick={() => onSelect(entry)}
      className={cn(
        "flex h-[24px] w-full items-center gap-1 text-left",
        isSelected
          ? "bg-accent text-accent-foreground"
          : "text-foreground hover:bg-accent/60",
      )}
      style={indent}
      title={entry.path}
    >
      <span className="size-3.5 shrink-0" aria-hidden />
      <FileText className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
    </button>
  );
}
