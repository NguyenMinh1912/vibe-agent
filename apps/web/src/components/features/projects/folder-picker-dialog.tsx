"use client";

import {
  AlertTriangle,
  ArrowUp,
  Folder,
  FolderGit2,
  FolderPlus,
  Home,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { useAuth } from "@/components/features/auth";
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
import {
  ApiClientError,
  browseFolderRequest,
  createFolderRequest,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { BrowseFolderDTO } from "@/lib/validations/filesystem-schema";

type Props = {
  open: boolean;
  initialPath?: string;
  /**
   * The user's currently-selected host. When `null`/`undefined` the
   * picker can't browse anything (the backend would reject with
   * `HOST_NOT_CONFIGURED` — VIBE-169), so the dialog renders a
   * "configure a host first" empty state instead — unless the
   * deployment runs in in-process host mode (VIBE-357), where no host
   * is required.
   */
  activeHostId?: string | null;
  onOpenChange: (open: boolean) => void;
  onSelect: (path: string) => void;
};

export function FolderPickerDialog({
  open,
  initialPath,
  activeHostId,
  onOpenChange,
  onSelect,
}: Props) {
  const { inProcessHostMode } = useAuth();
  const hasHost = Boolean(activeHostId) || inProcessHostMode;
  const [data, setData] = useState<BrowseFolderDTO | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderError, setNewFolderError] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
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
      setNewFolderOpen(false);
      setNewFolderName("");
      setNewFolderError(null);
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
    if (!hasHost) return;
    const ref = requestIdRef;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadPath(initialPath);
    });
    return () => {
      cancelled = true;
      ref.current++;
    };
  }, [open, initialPath, loadPath, hasHost]);

  useEffect(() => {
    if (open) return;
    queueMicrotask(() => {
      setData(null);
      setPathInput("");
      setSearchQuery("");
      setError(null);
      setLoading(false);
      setNewFolderOpen(false);
      setNewFolderName("");
      setNewFolderError(null);
      setCreatingFolder(false);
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

  async function handleCreateFolder(e: FormEvent) {
    e.preventDefault();
    if (!data) return;
    const name = newFolderName.trim();
    if (name.length === 0) {
      setNewFolderError("Name is required");
      return;
    }
    setCreatingFolder(true);
    setNewFolderError(null);
    try {
      const result = await createFolderRequest({ parent: data.path, name });
      setNewFolderOpen(false);
      setNewFolderName("");
      await loadPath(data.path);
      setPathInput(result.path);
    } catch (err) {
      setNewFolderError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to create folder",
      );
    } finally {
      setCreatingFolder(false);
    }
  }

  const filteredEntries = data
    ? searchQuery.trim()
      ? data.entries.filter((e) =>
          e.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
        )
      : data.entries
    : [];

  if (!hasHost) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>No host configured</DialogTitle>
            <DialogDescription>
              You must configure a host before you can browse folders.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-start gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
            <p className="text-muted-foreground">
              The folder picker reads files from the host machine running
              your sessions. Connect a host first so we know whose
              filesystem to read.
            </p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button asChild>
              <Link href="/hosts">Configure host</Link>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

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

        <div className="flex items-center gap-2">
          <div className="relative flex flex-1 items-center">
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
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setNewFolderOpen(true);
              setNewFolderError(null);
            }}
            disabled={!data || loading || newFolderOpen}
            title="Create folder in current directory"
          >
            <FolderPlus className="size-4" />
            New folder
          </Button>
        </div>

        {newFolderOpen ? (
          <form
            onSubmit={handleCreateFolder}
            className="flex flex-col gap-1 rounded-md border border-border bg-muted/30 p-2"
          >
            <div className="flex items-center gap-2">
              <FolderPlus className="size-4 shrink-0 text-muted-foreground" />
              <Input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name"
                className="h-8 text-sm"
                autoFocus
                disabled={creatingFolder}
                spellCheck={false}
                autoComplete="off"
              />
              <Button
                type="submit"
                size="sm"
                disabled={creatingFolder || newFolderName.trim().length === 0}
              >
                {creatingFolder ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "Create"
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setNewFolderOpen(false);
                  setNewFolderName("");
                  setNewFolderError(null);
                }}
                disabled={creatingFolder}
              >
                Cancel
              </Button>
            </div>
            {newFolderError ? (
              <p className="pl-6 text-xs text-destructive">{newFolderError}</p>
            ) : null}
          </form>
        ) : null}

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
