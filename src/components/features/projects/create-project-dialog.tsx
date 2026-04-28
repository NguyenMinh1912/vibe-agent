"use client";

import { FolderOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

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
import { Label } from "@/components/ui/label";
import { ApiClientError, createProjectRequest } from "@/lib/api-client";
import { CreateProjectSchema } from "@/lib/validations/project-schema";

import { FolderPickerDialog } from "./folder-picker-dialog";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function CreateProjectDialog({ open, onOpenChange }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [repoPath, setRepoPath] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  function reset() {
    setName("");
    setKey("");
    setRepoPath("");
    setError(null);
    setSubmitting(false);
    setPickerOpen(false);
  }

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    if (!next) reset();
    onOpenChange(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedKey = key.trim();
    const parsed = CreateProjectSchema.safeParse({
      name,
      repoPath,
      ...(trimmedKey.length > 0 ? { key: trimmedKey } : {}),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSubmitting(true);
    try {
      const project = await createProjectRequest(parsed.data);
      onOpenChange(false);
      reset();
      router.push(`/projects/${project.id}`);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent>
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>
            Projects group related issues and Claude Code sessions.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <Label htmlFor="project-name">Name</Label>
            <Input
              id="project-name"
              autoFocus
              placeholder="Mobile app rewrite"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={100}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="project-key">
              Key{" "}
              <span className="text-xs font-normal text-muted-foreground">
                (optional)
              </span>
            </Label>
            <Input
              id="project-key"
              placeholder="ABC"
              value={key}
              onChange={(e) => setKey(e.target.value.toUpperCase())}
              maxLength={10}
              spellCheck={false}
              autoComplete="off"
              className="font-mono uppercase"
            />
            <p className="text-xs text-muted-foreground">
              Short identifier used to prefix issue keys (e.g. ABC-1).
              Leave blank to auto-generate from the project name.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="project-repo-path">Repository path</Label>
            <div className="flex gap-2">
              <Input
                id="project-repo-path"
                placeholder="/Users/you/code/my-repo"
                value={repoPath}
                onChange={(e) => setRepoPath(e.target.value)}
                required
                maxLength={1024}
                spellCheck={false}
                autoComplete="off"
                className="font-mono text-sm"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => setPickerOpen(true)}
                disabled={submitting}
              >
                <FolderOpen className="size-4" />
                Browse
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Absolute path to the git repo where session worktrees will be
              created.
            </p>
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Creating…" : "Create project"}
            </Button>
          </DialogFooter>
        </form>
        </DialogContent>
      </Dialog>
      <FolderPickerDialog
        open={pickerOpen}
        initialPath={repoPath.trim() || undefined}
        onOpenChange={setPickerOpen}
        onSelect={(path) => setRepoPath(path)}
      />
    </>
  );
}
