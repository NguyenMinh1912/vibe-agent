"use client";

import { Loader2, Save } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { MonacoFileEditor } from "@/components/features/editor/monaco-file-editor";
import { WorktreeFileTree } from "@/components/features/editor/worktree-file-tree";
import { Button } from "@/components/ui/button";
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
import type {
  WorktreeEntryDTO,
  WorktreeFileContentDTO,
} from "@/lib/validations/editor-schema";

type Props = {
  issueId: string;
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

export function IssueEditorView({ issueId }: Props) {
  const [selected, setSelected] = useState<WorktreeEntryDTO | null>(null);
  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [draft, setDraft] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = loaded && !loaded.isBinary && draft !== loaded.original;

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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        if (loaded && !loaded.isBinary) {
          event.preventDefault();
          void handleSave();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave, loaded]);

  return (
    <ResizablePanelGroup direction="horizontal" className="h-full w-full">
      <ResizablePanel defaultSize={22} minSize={12} maxSize={40}>
        <div className="flex h-full flex-col border-r border-border/60 bg-muted/20">
          <div className="shrink-0 border-b border-border/60 px-3 py-2 text-xs font-medium text-muted-foreground">
            Worktree files
          </div>
          <div className="flex-1 overflow-y-auto px-1">
            <WorktreeFileTree
              issueId={issueId}
              selectedPath={selected?.path ?? null}
              onSelect={handleSelect}
            />
          </div>
        </div>
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel defaultSize={78} minSize={40}>
        <div className="flex h-full flex-col">
          <EditorHeader
            path={loaded?.path ?? null}
            dirty={!!dirty}
            saving={saving}
            canSave={!!loaded && !loaded.isBinary}
            onSave={handleSave}
          />
          <div className="min-h-0 flex-1">
            {loading ? (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" />
                Loading file…
              </div>
            ) : error ? (
              <div className="px-4 py-3 text-sm text-destructive">{error}</div>
            ) : !loaded ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                Select a file to start editing.
              </div>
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
  );
}

function EditorHeader({
  path,
  dirty,
  saving,
  canSave,
  onSave,
}: {
  path: string | null;
  dirty: boolean;
  saving: boolean;
  canSave: boolean;
  onSave: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5">
      <div className="min-w-0 truncate text-xs text-muted-foreground">
        {path ? (
          <>
            <span className="font-mono text-foreground">{path}</span>
            {dirty ? (
              <span className="ml-2 text-[color:var(--warning)]">●</span>
            ) : null}
          </>
        ) : (
          "No file selected"
        )}
      </div>
      <Button
        type="button"
        variant="default"
        size="sm"
        disabled={!canSave || saving || !dirty}
        onClick={onSave}
      >
        {saving ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Save className="size-3.5" />
        )}
        Save
      </Button>
    </div>
  );
}
