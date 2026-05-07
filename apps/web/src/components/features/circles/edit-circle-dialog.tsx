"use client";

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
import { Textarea } from "@/components/ui/textarea";
import { ApiClientError, updateIssueCircleRequest } from "@/lib/api-client";
import type {
  IssueCircleDTO,
  UpdateIssueCircleInput,
} from "@/lib/validations/issue-circle-schema";
import { UpdateIssueCircleSchema } from "@/lib/validations/issue-circle-schema";

type EditableCircle = Pick<IssueCircleDTO, "id" | "name" | "description">;

type Props = {
  open: boolean;
  projectId: string;
  circle: EditableCircle;
  onOpenChange: (open: boolean) => void;
  onUpdated?: (circle: IssueCircleDTO) => void;
};

export function EditCircleDialog({
  open,
  projectId,
  circle,
  onOpenChange,
  onUpdated,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Circle settings</DialogTitle>
          <DialogDescription>
            Update the circle&apos;s name and description.
          </DialogDescription>
        </DialogHeader>
        {/* Mount the form fresh whenever the dialog opens so its state is
            seeded from the latest circle props without an effect. */}
        {open ? (
          <EditCircleForm
            projectId={projectId}
            circle={circle}
            onCancel={() => onOpenChange(false)}
            onSaved={(updated) => {
              onOpenChange(false);
              onUpdated?.(updated);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EditCircleForm({
  projectId,
  circle,
  onCancel,
  onSaved,
}: {
  projectId: string;
  circle: EditableCircle;
  onCancel: () => void;
  onSaved: (circle: IssueCircleDTO) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(circle.name);
  const [description, setDescription] = useState(circle.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedDescription = description.trim();
    const originalDescription = (circle.description ?? "").trim();
    const patch: UpdateIssueCircleInput = {};
    if (name.trim() !== circle.name) patch.name = name;
    if (trimmedDescription !== originalDescription) {
      patch.description = trimmedDescription;
    }

    if (Object.keys(patch).length === 0) {
      onCancel();
      return;
    }

    const parsed = UpdateIssueCircleSchema.safeParse(patch);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSubmitting(true);
    try {
      const updated = await updateIssueCircleRequest(
        projectId,
        circle.id,
        parsed.data,
      );
      window.dispatchEvent(
        new CustomEvent("circle-updated", { detail: updated }),
      );
      router.refresh();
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
        <Label htmlFor="edit-circle-name">Name</Label>
        <Input
          id="edit-circle-name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={80}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="edit-circle-description">
          Description{" "}
          <span className="text-xs font-normal text-muted-foreground">
            (optional)
          </span>
        </Label>
        <Textarea
          id="edit-circle-description"
          placeholder="What is this circle for?"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={2000}
          rows={3}
        />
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
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? "Saving…" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}
