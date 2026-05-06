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
import { ApiClientError, createIssueCircleRequest } from "@/lib/api-client";
import { CreateIssueCircleSchema } from "@/lib/validations/issue-circle-schema";
import type { IssueCircleDTO } from "@/lib/validations/issue-circle-schema";

type Props = {
  open: boolean;
  projectId: string;
  onOpenChange: (open: boolean) => void;
  // Caller can react (e.g. refresh sidebar list, navigate) when a new
  // circle is created. Defaults to navigating to the circle page.
  onCreated?: (circle: IssueCircleDTO) => void;
};

export function CreateCircleDialog({
  open,
  projectId,
  onOpenChange,
  onCreated,
}: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function reset() {
    setName("");
    setDescription("");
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
    const parsed = CreateIssueCircleSchema.safeParse({
      name,
      description: description.trim().length > 0 ? description : undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }
    setSubmitting(true);
    try {
      const circle = await createIssueCircleRequest(projectId, parsed.data);
      onOpenChange(false);
      reset();
      if (onCreated) {
        onCreated(circle);
      } else {
        router.push(`/projects/${projectId}/circles/${circle.id}`);
        router.refresh();
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New circle</DialogTitle>
          <DialogDescription>
            Group related issues together. You can add issues from the circle
            page once it&apos;s created.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <Label htmlFor="circle-name">Name</Label>
            <Input
              id="circle-name"
              autoFocus
              placeholder="Sprint 12"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={80}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="circle-description">
              Description{" "}
              <span className="text-xs font-normal text-muted-foreground">
                (optional)
              </span>
            </Label>
            <Textarea
              id="circle-description"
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
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Creating…" : "Create circle"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
