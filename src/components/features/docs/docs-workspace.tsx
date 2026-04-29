"use client";

import { FileText, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import {
  ApiClientError,
  createDocRequest,
  deleteDocRequest,
  updateDocRequest,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { DocDTO } from "@/lib/validations/doc-schema";

type Props = {
  projectId: string;
  initialDocs: DocDTO[];
};

const AUTOSAVE_DELAY = 800;

export function DocsWorkspace({ projectId, initialDocs }: Props) {
  const [docs, setDocs] = useState<DocDTO[]>(initialDocs);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialDocs[0]?.id ?? null,
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = useMemo(
    () => docs.find((d) => d.id === selectedId) ?? null,
    [docs, selectedId],
  );

  const handleCreate = useCallback(async () => {
    if (creating) return;
    setError(null);
    setCreating(true);
    try {
      const doc = await createDocRequest(projectId, { title: "Untitled" });
      setDocs((prev) => [doc, ...prev]);
      setSelectedId(doc.id);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create doc",
      );
    } finally {
      setCreating(false);
    }
  }, [creating, projectId]);

  const handleDelete = useCallback(
    async (id: string) => {
      const target = docs.find((d) => d.id === id);
      if (!target) return;
      const confirmed = window.confirm(
        `Delete "${target.title || "Untitled"}"? This can't be undone.`,
      );
      if (!confirmed) return;
      try {
        await deleteDocRequest(id);
        setDocs((prev) => prev.filter((d) => d.id !== id));
        setSelectedId((curr) => {
          if (curr !== id) return curr;
          const remaining = docs.filter((d) => d.id !== id);
          return remaining[0]?.id ?? null;
        });
      } catch (err) {
        setError(
          err instanceof ApiClientError ? err.message : "Failed to delete doc",
        );
      }
    },
    [docs],
  );

  const handleDocSaved = useCallback((doc: DocDTO) => {
    setDocs((prev) => {
      const next = prev.map((d) => (d.id === doc.id ? doc : d));
      next.sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
      return next;
    });
  }, []);

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[420px] overflow-hidden rounded-md border bg-background">
      <ResizablePanelGroup direction="horizontal">
        <ResizablePanel defaultSize={26} minSize={18} maxSize={45}>
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <span className="text-sm font-medium">Docs</span>
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={handleCreate}
                disabled={creating}
                aria-label="New doc"
                title="New doc"
              >
                <Plus className="size-4" />
              </Button>
            </div>
            {error ? (
              <p className="border-b bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
                {error}
              </p>
            ) : null}
            <div className="flex-1 overflow-y-auto p-1">
              {docs.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                  No docs yet. Create your first one to get started.
                </div>
              ) : (
                <ul className="space-y-0.5">
                  {docs.map((doc) => (
                    <DocListItem
                      key={doc.id}
                      doc={doc}
                      active={doc.id === selectedId}
                      onSelect={() => setSelectedId(doc.id)}
                      onDelete={() => handleDelete(doc.id)}
                    />
                  ))}
                </ul>
              )}
            </div>
          </div>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel defaultSize={74}>
          {selected ? (
            <DocEditor
              key={selected.id}
              doc={selected}
              onSaved={handleDocSaved}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
              <FileText className="size-8 opacity-50" />
              <p>Select a doc on the left, or create a new one.</p>
              <Button onClick={handleCreate} disabled={creating} size="sm">
                <Plus className="size-4" /> New doc
              </Button>
            </div>
          )}
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

function DocListItem({
  doc,
  active,
  onSelect,
  onDelete,
}: {
  doc: DocDTO;
  active: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  return (
    <li>
      <div
        className={cn(
          "group flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-colors",
          active ? "bg-muted" : "hover:bg-muted/60",
        )}
      >
        <button
          type="button"
          onClick={onSelect}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <FileText className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{doc.title || "Untitled"}</span>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              className="size-6 opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100"
              aria-label="Doc actions"
              onClick={(e) => e.stopPropagation()}
            >
              <MoreHorizontal className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={onDelete}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="size-3.5" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}

function DocEditor({
  doc,
  onSaved,
}: {
  doc: DocDTO;
  onSaved: (doc: DocDTO) => void;
}) {
  const [title, setTitle] = useState(doc.title);
  const [content, setContent] = useState<string | null>(doc.content);
  const [savedAt, setSavedAt] = useState<string | null>(doc.updatedAt);
  const [savingError, setSavingError] = useState<string | null>(null);

  const lastSavedRef = useRef({ title: doc.title, content: doc.content });
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);

  const flush = useCallback(async () => {
    if (inFlightRef.current) return;
    const nextTitle = title.trim() || "Untitled";
    const nextContent = content;
    if (
      nextTitle === lastSavedRef.current.title &&
      nextContent === lastSavedRef.current.content
    ) {
      return;
    }
    inFlightRef.current = true;
    setSavingError(null);
    try {
      const updated = await updateDocRequest(doc.id, {
        title: nextTitle,
        content: nextContent,
      });
      lastSavedRef.current = {
        title: updated.title,
        content: updated.content,
      };
      setSavedAt(updated.updatedAt);
      onSaved(updated);
    } catch (err) {
      setSavingError(
        err instanceof ApiClientError ? err.message : "Failed to save",
      );
    } finally {
      inFlightRef.current = false;
    }
  }, [content, doc.id, onSaved, title]);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      void flush();
    }, AUTOSAVE_DELAY);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [flush]);

  // Flush pending changes on unmount.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      void flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void flush()}
          placeholder="Untitled"
          className="h-9 border-none bg-transparent px-0 text-lg font-semibold shadow-none focus-visible:ring-0"
          maxLength={200}
        />
        <SaveStatus error={savingError} savedAt={savedAt} />
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <RichTextEditor
          value={content}
          onChange={setContent}
          onBlur={() => void flush()}
          placeholder="Start writing… use / for blocks."
          autoFocus
        />
      </div>
    </div>
  );
}

function SaveStatus({
  error,
  savedAt,
}: {
  error: string | null;
  savedAt: string | null;
}) {
  if (error) {
    return <span className="text-xs text-destructive">{error}</span>;
  }
  if (!savedAt) return null;
  return (
    <span className="shrink-0 text-xs text-muted-foreground">
      Saved {formatRelative(savedAt)}
    </span>
  );
}

function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  const now = Date.now();
  const diff = Math.max(0, now - then);
  const sec = Math.floor(diff / 1000);
  if (sec < 5) return "just now";
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return new Date(iso).toLocaleDateString();
}
