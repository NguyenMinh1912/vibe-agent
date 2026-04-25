"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiClientError, updateIssueRequest } from "@/lib/api-client";
import {
  UpdateIssueSchema,
  type IssueDTO,
  type IssuePriority,
  type IssueStatus,
  type UpdateIssueInput,
} from "@/lib/validations/issue-schema";
import { cn } from "@/lib/utils";

import {
  PRIORITY_LABEL_DB,
  PRIORITY_OPTIONS,
  STATUS_LABEL_DB,
  STATUS_OPTIONS,
} from "./issue-display";

type Props = {
  issue: IssueDTO;
  onSaved: (issue: IssueDTO) => void;
  onCancel: () => void;
  idPrefix?: string;
};

const selectClass = cn(
  "flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

export function EditIssueForm({
  issue,
  onSaved,
  onCancel,
  idPrefix = "edit-issue",
}: Props) {
  const [title, setTitle] = useState(issue.title);
  const [description, setDescription] = useState(issue.description ?? "");
  const [status, setStatus] = useState<IssueStatus>(issue.status);
  const [priority, setPriority] = useState<IssuePriority>(issue.priority);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedDescription = description.trim();
    const patch: UpdateIssueInput = {};
    if (title !== issue.title) patch.title = title;
    if (trimmedDescription !== (issue.description ?? "")) {
      patch.description = trimmedDescription === "" ? null : trimmedDescription;
    }
    if (status !== issue.status) patch.status = status;
    if (priority !== issue.priority) patch.priority = priority;

    if (Object.keys(patch).length === 0) {
      onCancel();
      return;
    }

    const parsed = UpdateIssueSchema.safeParse(patch);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSubmitting(true);
    try {
      const updated = await updateIssueRequest(issue.id, parsed.data);
      onSaved(updated);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-title`}>Title</Label>
        <Input
          id={`${idPrefix}-title`}
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          maxLength={200}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-description`}>Description</Label>
        <Textarea
          id={`${idPrefix}-description`}
          placeholder="Add more context (optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={5000}
          rows={6}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-status`}>Status</Label>
          <select
            id={`${idPrefix}-status`}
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
          <Label htmlFor={`${idPrefix}-priority`}>Priority</Label>
          <select
            id={`${idPrefix}-priority`}
            className={selectClass}
            value={priority}
            onChange={(e) => setPriority(e.target.value as IssuePriority)}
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
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
