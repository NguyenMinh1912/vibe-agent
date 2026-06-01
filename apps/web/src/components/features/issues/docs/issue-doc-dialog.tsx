"use client";

import { Pencil } from "lucide-react";
import { useEffect, useState } from "react";

import { TiptapMarkdown } from "@/components/features/docs/tiptap-markdown";
import { TiptapMarkdownEditor } from "@/components/features/docs/tiptap-markdown-editor";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ApiClientError,
  createDocumentRequest,
  updateDocumentRequest,
} from "@/lib/api-client";
import { formatDateTime } from "@/lib/date-format";
import type {
  DocumentDTO,
  DocumentLinkEntity,
} from "@/lib/validations/document-schema";

export type IssueDocDialogState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "view"; doc: DocumentDTO }
  | { mode: "edit"; doc: DocumentDTO };

type Props = {
  issueId: string;
  state: IssueDocDialogState;
  // Which document namespace newly-created docs land in. Defaults to the
  // human "issue" docs; the Agent docs section passes "agent_issue_docs".
  linkEntity?: DocumentLinkEntity;
  onClose: () => void;
  onEdit: (doc: DocumentDTO) => void;
  onView: (doc: DocumentDTO) => void;
  onSaved: (doc: DocumentDTO, action: "created" | "updated") => void;
};

const MAX_TITLE = 200;

export function IssueDocDialog({
  issueId,
  state,
  linkEntity = "issue",
  onClose,
  onEdit,
  onView,
  onSaved,
}: Props) {
  const open = state.mode !== "closed";

  const initialTitle = state.mode === "view" || state.mode === "edit"
    ? state.doc.title
    : "";
  const initialContent = state.mode === "view" || state.mode === "edit"
    ? state.doc.content ?? ""
    : "";

  const [title, setTitle] = useState(initialTitle);
  const [content, setContent] = useState(initialContent);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset draft when the dialog target changes (open/close, switching docs).
  const targetKey =
    state.mode === "view" || state.mode === "edit"
      ? `${state.mode}:${state.doc.id}`
      : state.mode;
  useEffect(() => {
    if (state.mode === "closed") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset draft fields when the dialog target changes
    setTitle(initialTitle);
    setContent(initialContent);
    setError(null);
    setSaving(false);
    // targetKey is the only thing that can change between resets; initial*
    // are derived from state and would re-fire on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey]);

  function handleOpenChange(next: boolean) {
    if (saving) return;
    if (!next) onClose();
  }

  async function handleSave() {
    const trimmed = title.trim();
    if (!trimmed) {
      setError("Title is required");
      return;
    }
    if (trimmed.length > MAX_TITLE) {
      setError(`Title must be ${MAX_TITLE} characters or fewer`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (state.mode === "create") {
        const created = await createDocumentRequest({
          linkEntity,
          linkId: issueId,
          title: trimmed,
          content,
        });
        onSaved(created, "created");
      } else if (state.mode === "edit") {
        const updated = await updateDocumentRequest(state.doc.id, {
          title: trimmed,
          content,
        });
        onSaved(updated, "updated");
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to save doc",
      );
    } finally {
      setSaving(false);
    }
  }

  const isEditing = state.mode === "create" || state.mode === "edit";
  const heading =
    state.mode === "create"
      ? "New doc"
      : state.mode === "edit"
        ? "Edit doc"
        : state.mode === "view"
          ? state.doc.title
          : "";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:w-full sm:max-w-5xl sm:rounded-lg sm:border">
        <DialogHeader className="shrink-0 border-b border-border/60 px-3 py-3 sm:px-6 sm:py-4">
          <DialogTitle className="truncate pr-8 text-sm sm:text-base">
            {heading}
          </DialogTitle>
          {state.mode === "view" ? (
            <p className="text-xs text-muted-foreground">
              Updated {formatDateTime(state.doc.updatedAt)}
            </p>
          ) : null}
        </DialogHeader>

        {isEditing ? (
          <div className="shrink-0 space-y-2 border-b border-border/60 px-3 py-3 sm:px-6 sm:py-4">
            <label
              htmlFor="issue-doc-title"
              className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
            >
              Title
            </label>
            <Input
              id="issue-doc-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Doc title"
              autoFocus
              disabled={saving}
              maxLength={MAX_TITLE}
            />
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-6 sm:py-4">
          {state.mode === "view" ? (
            state.doc.content && state.doc.content.trim() ? (
              <TiptapMarkdown content={state.doc.content} />
            ) : (
              <p className="text-sm text-muted-foreground">
                This doc is empty.
              </p>
            )
          ) : isEditing ? (
            <TiptapMarkdownEditor
              key={state.mode === "edit" ? state.doc.id : "create"}
              initialMarkdown={initialContent}
              onChange={setContent}
            />
          ) : null}
        </div>

        {error ? (
          <p
            className="shrink-0 px-3 pt-2 text-sm text-destructive sm:px-6"
            role="alert"
          >
            {error}
          </p>
        ) : null}

        <DialogFooter className="shrink-0 border-t border-border/60 px-3 py-3 sm:px-6 sm:py-4">
          {state.mode === "view" ? (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={onClose}
                disabled={saving}
              >
                Close
              </Button>
              <Button type="button" onClick={() => onEdit(state.doc)}>
                <Pencil className="size-3.5" />
                Edit
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  if (state.mode === "edit") onView(state.doc);
                  else onClose();
                }}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="button" onClick={handleSave} disabled={saving}>
                {saving
                  ? "Saving…"
                  : state.mode === "create"
                    ? "Create"
                    : "Save"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
