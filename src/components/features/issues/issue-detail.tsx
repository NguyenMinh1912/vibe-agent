"use client";

import { useRouter } from "next/navigation";
import { useState, type FocusEvent } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiClientError, updateIssueRequest } from "@/lib/api-client";
import type {
  IssueDTO,
  IssuePriority,
  IssueStatus,
  UpdateIssueInput,
} from "@/lib/validations/issue-schema";

import { DeleteIssueButton } from "./delete-issue-button";
import { PrioritySelect } from "./priority-select";
import { StatusSelect } from "./status-select";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

type Props = {
  issue: IssueDTO;
};

export function IssueDetail({ issue: initial }: Props) {
  const router = useRouter();
  const [issue, setIssue] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function patch(input: UpdateIssueInput, previous: IssueDTO) {
    setError(null);
    setPending(true);
    try {
      const next = await updateIssueRequest(issue.id, input);
      setIssue(next);
      router.refresh();
    } catch (err) {
      setIssue(previous);
      setTitle(previous.title);
      setDescription(previous.description ?? "");
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
    } finally {
      setPending(false);
    }
  }

  function handleTitleBlur(e: FocusEvent<HTMLInputElement>) {
    const next = e.target.value.trim();
    if (!next) {
      setTitle(issue.title);
      return;
    }
    if (next === issue.title) return;
    void patch({ title: next }, issue);
  }

  function handleDescriptionBlur(e: FocusEvent<HTMLTextAreaElement>) {
    const raw = e.target.value;
    const trimmed = raw.trim();
    const next = trimmed === "" ? null : trimmed;
    if (next === (issue.description ?? null)) return;
    void patch({ description: next }, issue);
  }

  function handleStatusChange(next: IssueStatus) {
    if (next === issue.status) return;
    void patch({ status: next }, issue);
  }

  function handlePriorityChange(next: IssuePriority) {
    if (next === issue.priority) return;
    void patch({ priority: next }, issue);
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Label htmlFor="issue-detail-title" className="sr-only">
          Title
        </Label>
        <Input
          id="issue-detail-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={handleTitleBlur}
          maxLength={200}
          disabled={pending}
          className="h-auto border-none bg-transparent px-0 text-2xl font-semibold tracking-tight shadow-none focus-visible:ring-0"
        />
        <p className="text-xs text-muted-foreground">
          Last updated {dateFormat.format(new Date(issue.updatedAt))}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <StatusSelect
          value={issue.status}
          onChange={handleStatusChange}
          disabled={pending}
        />
        <PrioritySelect
          value={issue.priority}
          onChange={handlePriorityChange}
          disabled={pending}
        />
        <div className="flex-1" />
        <DeleteIssueButton issueId={issue.id} projectId={issue.projectId} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="issue-detail-description">Description</Label>
        <Textarea
          id="issue-detail-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={handleDescriptionBlur}
          maxLength={10_000}
          rows={8}
          placeholder="Add more context…"
          disabled={pending}
        />
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
