"use client";

import {
  ArrowUp,
  Folder,
  FolderGit2,
  Home,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ApiClientError, browseFolderRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { BrowseFolderDTO } from "@/lib/validations/filesystem-schema";

type Props = {
  open: boolean;
  initialPath?: string;
  onOpenChange: (open: boolean) => void;
  onSelect: (path: string) => void;
};

export function FolderPickerDialog({
  open,
  initialPath,
  onOpenChange,
  onSelect,
}: Props) {
  const [data, setData] = useState<BrowseFolderDTO | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestIdRef = useRef(0);

  const loadPath = useCallback(async (path?: string) => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await browseFolderRequest(path);
      if (reqId !== requestIdRef.current) return;
      setData(result);
      setPathInput(result.path);
      setSearchQuery("");
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to read directory",
      );
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const ref = requestIdRef;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadPath(initialPath);
    });
    return () => {
      cancelled = true;
      ref.current++;
    };
  }, [open, initialPath, loadPath]);

  useEffect(() => {
    if (open) return;
    queueMicrotask(() => {
      setData(null);
      setPathInput("");
      setSearchQuery("");
      setError(null);
      setLoading(false);
    });
  }, [open]);

  function handlePathSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = pathInput.trim();
    if (trimmed.length === 0) return;
    void loadPath(trimmed);
  }

  function handleSelect() {
    if (!data) return;
    onSelect(data.path);
    onOpenChange(false);
  }

  const filteredEntries = data
    ? searchQuery.trim()
      ? data.entries.filter((e) =>
          e.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
        )
      : data.entries
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Select a folder</DialogTitle>
          <DialogDescription>
            Browse the filesystem and pick the git repository for this project.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handlePathSubmit} className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => loadPath(data?.home)}
            disabled={loading}
            aria-label="Go to home directory"
            title="Home"
          >
            <Home className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => data?.parent && loadPath(data.parent)}
            disabled={loading || !data?.parent}
            aria-label="Go to parent directory"
            title="Parent directory"
          >
            <ArrowUp className="size-4" />
          </Button>
          <Input
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            placeholder="/absolute/path"
            spellCheck={false}
            autoComplete="off"
            className="font-mono text-sm"
          />
          <Button
            type="submit"
            variant="outline"
            size="icon"
            disabled={loading}
            aria-label="Reload"
            title="Go"
          >
            <RefreshCw
              className={cn("size-4", loading && "animate-spin")}
            />
          </Button>
        </form>

        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search folders…"
            className="pl-8 text-sm"
            disabled={!data || loading}
            autoComplete="off"
          />
        </div>

        <div className="h-72 overflow-y-auto rounded-md border border-border bg-background">
          {loading && !data ? (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
            </div>
          ) : error ? (
            <div className="flex h-full items-center justify-center px-4 text-center text-sm text-destructive">
              {error}
            </div>
          ) : data && data.entries.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              No subdirectories
            </div>
          ) : data && filteredEntries.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              No matching folders
            </div>
          ) : data ? (
            <ul className="py-1">
              {filteredEntries.map((entry) => (
                <li key={entry.path}>
                  <button
                    type="button"
                    onDoubleClick={() => loadPath(entry.path)}
                    onClick={() => setPathInput(entry.path)}
                    className={cn(
                      "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent",
                      pathInput === entry.path && "bg-accent",
                    )}
                    title={
                      entry.isGitRepo
                        ? `${entry.name} (git repository)`
                        : entry.name
                    }
                  >
                    {entry.isGitRepo ? (
                      <FolderGit2 className="size-4 shrink-0 text-primary" />
                    ) : (
                      <Folder className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">{entry.name}</span>
                    {entry.isGitRepo ? (
                      <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">
                        git
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <p className="text-xs text-muted-foreground">
          Double-click a folder to enter it. Click once to highlight, then
          choose to select. Folders with a <code>.git</code> directory are
          marked.
        </p>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" onClick={handleSelect} disabled={!data}>
            Select this folder
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
