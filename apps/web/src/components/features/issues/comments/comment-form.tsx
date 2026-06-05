"use client";

import { useRef, useState } from "react";
import { ImageIcon, Loader2, X } from "lucide-react";

import { uploadImageRequest } from "@/lib/api-client";
import type { UploadDTO } from "@/lib/validations/upload-schema";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { CommentInput } from "./comment-input";

type Props = {
  initialValue?: string;
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  rows?: number;
  busy?: boolean;
  // Tight layout for places like the stream card's bottom-pinned bar,
  // where vertical room is at a premium. Hides the keyboard-hint line
  // and shrinks the editor (VIBE-292).
  compact?: boolean;
  // Enables pasting/dropping image attachments (VIBE-368). Off by default
  // so the chat composer and inline edit forms are unaffected.
  enableAttachments?: boolean;
  onSubmit: (
    content: string,
    attachmentIds: string[],
  ) => Promise<boolean | void> | boolean | void;
  onCancel?: () => void;
  className?: string;
};

// A pending or completed image upload shown in the composer's thumbnail
// strip. `uploading` items have no id yet; `error` items failed.
type PendingAttachment = {
  key: string;
  previewUrl: string;
  status: "uploading" | "done" | "error";
  upload?: UploadDTO;
};

export function CommentForm({
  initialValue = "",
  placeholder = "Write a comment… mention an agent with @name",
  submitLabel = "Comment",
  autoFocus = false,
  busy = false,
  compact = false,
  enableAttachments = false,
  onSubmit,
  onCancel,
  className,
}: Props) {
  const [draft, setDraft] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const keySeq = useRef(0);

  const uploading = attachments.some((a) => a.status === "uploading");
  const readyAttachments = attachments.filter(
    (a) => a.status === "done" && a.upload,
  );

  function addFiles(files: File[]) {
    for (const file of files) {
      const key = `att-${keySeq.current++}`;
      const previewUrl = URL.createObjectURL(file);
      setAttachments((prev) => [
        ...prev,
        { key, previewUrl, status: "uploading" },
      ]);
      void uploadImageRequest(file)
        .then((upload) => {
          setAttachments((prev) =>
            prev.map((a) =>
              a.key === key ? { ...a, status: "done", upload } : a,
            ),
          );
        })
        .catch(() => {
          setAttachments((prev) =>
            prev.map((a) => (a.key === key ? { ...a, status: "error" } : a)),
          );
        });
    }
  }

  function removeAttachment(key: string) {
    setAttachments((prev) => {
      const target = prev.find((a) => a.key === key);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((a) => a.key !== key);
    });
  }

  function resetAttachments() {
    setAttachments((prev) => {
      for (const a of prev) URL.revokeObjectURL(a.previewUrl);
      return [];
    });
  }

  async function commit() {
    const trimmed = draft.trim();
    const ids = readyAttachments.map((a) => a.upload!.id);
    if (!trimmed && ids.length === 0) return;
    if (uploading) return;
    setSubmitting(true);
    const ok = await onSubmit(trimmed, ids);
    setSubmitting(false);
    if (ok !== false) {
      setDraft(initialValue);
      resetAttachments();
    }
  }

  const disabled = submitting || busy;
  const canSubmit =
    !disabled &&
    !uploading &&
    (draft.trim().length > 0 || readyAttachments.length > 0);

  const input = (
    <CommentInput
      value={draft}
      onChange={setDraft}
      onSubmit={() => void commit()}
      onCancel={onCancel}
      onAddFiles={enableAttachments ? addFiles : undefined}
      disabled={disabled}
      autoFocus={autoFocus}
      placeholder={placeholder}
      compact={compact}
    />
  );

  const thumbnails =
    enableAttachments && attachments.length > 0 ? (
      <div className="flex flex-wrap gap-2">
        {attachments.map((a) => (
          <div
            key={a.key}
            className={cn(
              "group relative h-16 w-16 overflow-hidden rounded border border-border bg-muted",
              a.status === "error" && "border-destructive",
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={a.previewUrl}
              alt=""
              className="h-full w-full object-cover"
            />
            {a.status === "uploading" ? (
              <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => removeAttachment(a.key)}
              className="absolute right-0.5 top-0.5 rounded-full bg-background/80 p-0.5 text-muted-foreground opacity-0 transition group-hover:opacity-100 hover:text-foreground"
              aria-label="Remove image"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    ) : null;

  if (compact) {
    return (
      <div className={cn("space-y-2", className)}>
        {thumbnails}
        <div className="flex items-end gap-2">
          <div className="relative flex-1">{input}</div>
          {onCancel ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={onCancel}
              className="h-8 shrink-0 px-2 text-xs"
            >
              Cancel
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            onClick={() => void commit()}
            className="h-8 shrink-0 px-3 text-xs"
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="relative">{input}</div>
      {thumbnails}
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          {enableAttachments ? (
            <>
              <ImageIcon className="h-3 w-3" />
              Paste or drop an image ·{" "}
            </>
          ) : null}
          ⌘/Ctrl+Enter to submit{onCancel ? " · Esc to cancel" : ""}
        </p>
        <div className="flex items-center gap-2">
          {onCancel ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={onCancel}
            >
              Cancel
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            onClick={() => void commit()}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
