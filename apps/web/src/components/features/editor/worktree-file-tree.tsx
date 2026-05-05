"use client";

import { ChevronDown, ChevronRight, FileText, Loader2 } from "lucide-react";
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
    <div className="py-1 text-sm">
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
  const indent = useMemo(() => ({ paddingLeft: depth * 12 + 4 }), [depth]);

  if (entry.kind === "directory") {
    const dir = state[entry.path];
    const expanded = dir?.expanded ?? false;
    return (
      <div>
        <button
          type="button"
          onClick={() => onToggle(entry.path)}
          className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-foreground/80 hover:bg-accent/50"
          style={indent}
          title={entry.path}
        >
          {expanded ? (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate text-xs">{entry.name}</span>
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
            className="px-1 py-0.5 text-[11px] text-destructive"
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
        "flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-xs",
        isSelected ? "bg-accent text-accent-foreground" : "hover:bg-accent/50",
      )}
      style={indent}
      title={entry.path}
    >
      <FileText className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
    </button>
  );
}
