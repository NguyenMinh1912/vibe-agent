"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { ApiClientError, createIssueRequest } from "@/lib/api-client";
import {
  CreateIssueSchema,
  type IssuePriority,
  type IssueStatus,
} from "@/lib/validations/issue-schema";
import { cn } from "@/lib/utils";

import {
  PRIORITY_LABEL_DB,
  PRIORITY_OPTIONS,
  STATUS_LABEL_DB,
  STATUS_OPTIONS,
} from "./issue-display";

type Props = {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const selectClass = cn(
  "flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

export function CreateIssueDialog({ projectId, open, onOpenChange }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState<string | null>(null);
  const [status, setStatus] = useState<IssueStatus>("backlog");
  const [priority, setPriority] = useState<IssuePriority>("no_priority");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function reset() {
    setTitle("");
    setDescription(null);
    setStatus("backlog");
    setPriority("no_priority");
    setError(null);
    setSubmitting(false);
  }

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    if (!next) reset();
    onOpenChange(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const parsed = CreateIssueSchema.safeParse({
      projectId,
      title,
      description: description ?? undefined,
      status,
      priority,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSubmitting(true);
    try {
      const issue = await createIssueRequest(parsed.data);
      onOpenChange(false);
      reset();
      const params = new URLSearchParams(searchParams.toString());
      params.set("issue", issue.id);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New issue</DialogTitle>
          <DialogDescription>
            Capture work to do in this project.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <Label htmlFor="issue-title">Title</Label>
            <Input
              id="issue-title"
              autoFocus
              placeholder="Short summary"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={200}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="issue-description">Description</Label>
            <div
              id="issue-description"
              className="min-h-[7rem] max-h-[16rem] overflow-y-auto rounded-md border border-input bg-transparent p-3 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring"
            >
              <RichTextEditor
                value={description}
                placeholder="Add more context… Press / for commands"
                onChange={setDescription}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="issue-status">Status</Label>
              <select
                id="issue-status"
                className={selectClass}
                value={status}
                onChange={(e) => setStatus(e.target.value as IssueStatus)}
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL_DB[s]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="issue-priority">Priority</Label>
              <select
                id="issue-priority"
                className={selectClass}
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as IssuePriority)
                }
              >
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABEL_DB[p]}
                  </option>
                ))}
              </select>
            </div>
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
              {submitting ? "Creating…" : "Create issue"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
