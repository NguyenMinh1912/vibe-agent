"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Editor } from "@tiptap/react";
import { EditorContent, useEditor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";

import { uploadImageRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

import { buildExtensions } from "./extensions";
import {
  buildFileMentionSuggestion,
  buildSlashSuggestion,
} from "./suggestions";
import { BubbleToolbar } from "./bubble-toolbar";

export type RichTextEditorProps = {
  value: string | null;
  onChange?: (html: string | null) => void;
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent) => boolean;
  editable?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  className?: string;
  contentClassName?: string;
  /** Disable the floating selection toolbar. */
  hideBubbleMenu?: boolean;
  /**
   * When set, typing `@` opens a project-file picker. The chosen file's
   * full repo-relative path is stored on the resulting mention node.
   */
  projectId?: string | null;
};

const HTML_TAG_RE = /<[a-z][\s\S]*>/i;

/** Convert the stored value into HTML the editor can consume. */
function toEditorContent(value: string | null): string {
  if (!value) return "";
  if (HTML_TAG_RE.test(value)) return value;
  return value
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br />")}</p>`)
    .join("");
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function imageFilesFrom(list: FileList | null | undefined): File[] {
  if (!list) return [];
  return Array.from(list).filter((f) => f.type.startsWith("image/"));
}

// Uploads each image and inserts it as an image node at the current
// selection once it resolves. The stored `src` is the upload's URL, so the
// bytes are fetched on demand (and access-controlled) rather than inlined.
async function uploadAndInsertImages(editor: Editor, files: File[]) {
  for (const file of files) {
    try {
      const upload = await uploadImageRequest(file);
      editor
        .chain()
        .focus()
        .setImage({ src: upload.url, alt: upload.filename })
        .run();
    } catch (err) {
      console.error("Image upload failed", err);
    }
  }
}

export function RichTextEditor({
  value,
  onChange,
  onBlur,
  onKeyDown,
  editable = true,
  autoFocus = false,
  placeholder,
  className,
  contentClassName,
  hideBubbleMenu = false,
  projectId,
}: RichTextEditorProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  // Read inside the post-mount paste/drop handlers (which are created once in
  // the editor config and can't close over `editor` directly).
  const editorRef = useRef<Editor | null>(null);

  const slashSuggestion = useMemo(() => buildSlashSuggestion(), []);
  // The suggestion config is built once when the editor mounts so prop
  // changes don't tear down the editor (which would lose focus/selection
  // mid-keystroke). It reads the latest projectId via a ref-backed getter
  // — the getter is called only inside async callbacks, never during
  // render, so the react-hooks/refs warning doesn't apply.
  const projectIdRef = useRef<string | null | undefined>(projectId);
  useEffect(() => {
    projectIdRef.current = projectId;
  }, [projectId]);
  const getProjectId = useCallback(
    () => projectIdRef.current ?? null,
    [],
  );
  const fileMentionSuggestion = useMemo(
    // eslint-disable-next-line react-hooks/refs -- getter is invoked only inside post-render suggestion callbacks
    () => buildFileMentionSuggestion(getProjectId),
    [getProjectId],
  );

  const editor = useEditor({
    extensions: buildExtensions({
      placeholder,
      slashSuggestion,
      fileMentionSuggestion,
    }),
    content: toEditorContent(value),
    editable,
    autofocus: autoFocus ? "end" : false,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: cn("rte-content", contentClassName),
      },
      handlePaste: (_view, event) => {
        const ed = editorRef.current;
        if (!ed?.isEditable) return false;
        const files = imageFilesFrom(event.clipboardData?.files);
        if (files.length === 0) return false;
        // Intercept image paste: upload and insert as an image node instead
        // of letting ProseMirror drop a base64 data URI into the doc.
        event.preventDefault();
        void uploadAndInsertImages(ed, files);
        return true;
      },
      handleDrop: (_view, event) => {
        const ed = editorRef.current;
        if (!ed?.isEditable) return false;
        const files = imageFilesFrom(event.dataTransfer?.files);
        if (files.length === 0) return false;
        event.preventDefault();
        void uploadAndInsertImages(ed, files);
        return true;
      },
    },
    onUpdate({ editor }) {
      if (!onChange) return;
      const empty = editor.isEmpty;
      onChange(empty ? null : editor.getHTML());
    },
    onBlur() {
      onBlur?.();
    },
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // Sync external value into the editor when it changes from outside.
  useEffect(() => {
    if (!editor) return;
    const next = toEditorContent(value);
    if (editor.getHTML() === next) return;
    if (!next && editor.isEmpty) return;
    editor.commands.setContent(next, { emitUpdate: false });
  }, [value, editor]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editable);
  }, [editor, editable]);

  const handleWrapperKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (!onKeyDown) return;
      if (onKeyDown(e.nativeEvent)) e.preventDefault();
    },
    [onKeyDown],
  );

  if (!editor) {
    return (
      <div
        className={cn("rte-root", !editable && "rte-readonly", className)}
        aria-busy
      />
    );
  }

  return (
    <div
      ref={wrapperRef}
      className={cn("rte-root", !editable && "rte-readonly", className)}
      onKeyDown={handleWrapperKeyDown}
    >
      {editable && !hideBubbleMenu ? (
        <BubbleMenu
          editor={editor}
          options={{ placement: "top" }}
          shouldShow={({ editor, from, to }) => {
            if (!editor.isEditable) return false;
            if (from === to) return false;
            // Don't show inside code blocks.
            if (editor.isActive("codeBlock")) return false;
            return true;
          }}
        >
          <BubbleToolbar editor={editor} />
        </BubbleMenu>
      ) : null}
      <EditorContent editor={editor} />
    </div>
  );
}
