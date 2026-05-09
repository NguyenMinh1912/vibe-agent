"use client";

import { ChevronDown, ChevronRight, Folder, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ApiClientError, getWorktreeTreeRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { WorktreeEntryDTO } from "@/lib/validations/editor-schema";

type Props = {
  issueId: string;
  selectedPath: string | null;
  onSelect: (entry: WorktreeEntryDTO) => void;
};

type DirState = {
  loading: boolean;
  error: string | null;
  entries: WorktreeEntryDTO[] | null;
  expanded: boolean;
};

const FILE_ICON_COLOR: Record<string, string> = {
  ts: "#3178c6",
  tsx: "#3178c6",
  js: "#f1e05a",
  jsx: "#f1e05a",
  mjs: "#f1e05a",
  cjs: "#f1e05a",
  json: "#cbcb41",
  md: "#519aba",
  mdx: "#519aba",
  css: "#563d7c",
  scss: "#c6538c",
  html: "#e34c26",
  py: "#3572a5",
  rs: "#dea584",
  go: "#00add8",
  java: "#b07219",
  rb: "#701516",
  php: "#4f5d95",
  sh: "#89e051",
  yml: "#cb171e",
  yaml: "#cb171e",
  toml: "#9c4221",
  sql: "#dad8d8",
};

function fileIconColor(name: string): string {
  const ext = name.includes(".")
    ? name.split(".").pop()?.toLowerCase() ?? ""
    : "";
  return FILE_ICON_COLOR[ext] ?? "#969696";
}

export function WorktreeFileTree({ issueId, selectedPath, onSelect }: Props) {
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
        const tree = await getWorktreeTreeRequest(issueId, relPath || undefined);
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
    [issueId],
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
        return {
          ...prev,
          [relPath]: { ...cur, expanded: !cur.expanded },
        };
      });
      const cur = state[relPath];
      if (!cur || (cur.entries === null && !cur.loading)) {
        void loadDir(relPath);
      }
    },
    [loadDir, state],
  );

  const root = state[""];

  if (!root || root.loading) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        Loading…
      </div>
    );
  }
  if (root.error) {
    return (
      <div className="px-3 py-2 text-xs text-destructive">{root.error}</div>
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
          className="flex h-[22px] w-full items-center gap-1 text-left text-foreground hover:bg-accent/60"
          style={indent}
          title={entry.path}
        >
          {expanded ? (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <Folder
            className="size-3.5 shrink-0 text-editor-folder-icon"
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
        "flex h-[22px] w-full items-center gap-1 text-left",
        isSelected
          ? "bg-accent text-accent-foreground"
          : "text-foreground hover:bg-accent/60",
      )}
      style={indent}
      title={entry.path}
    >
      <span className="size-3.5 shrink-0" aria-hidden />
      <FileIcon name={entry.name} />
      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
    </button>
  );
}

function FileIcon({ name }: { name: string }) {
  const color = fileIconColor(name);
  return (
    <svg
      className="size-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
    >
      <path
        d="M9 1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5L9 1z"
        fill={color}
        fillOpacity="0.18"
        stroke={color}
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d="M9 1v4h4"
        stroke={color}
        strokeWidth="1"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}
