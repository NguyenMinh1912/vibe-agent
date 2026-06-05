"use client";

import { useEffect, useMemo, useRef } from "react";
import type { JSONContent } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";

import { splitAgentMentions } from "@/lib/comments/mentions";
import { cn } from "@/lib/utils";

import { AgentMention, AgentMentionPluginKey } from "./agent-mention-node";
import { buildAgentMentionSuggestion } from "./agent-mention-suggestion";

type Props = {
  // Markdown source (plain text with `[@Name](agent:id)` mention tokens).
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  onBlur?: () => void;
  // Called with image files pulled from a paste or drop. When provided, the
  // editor intercepts image clipboard/drag items instead of inserting them.
  onAddFiles?: (files: File[]) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  compact?: boolean;
  className?: string;
};

function imageFilesFrom(list: FileList | null | undefined): File[] {
  if (!list) return [];
  return Array.from(list).filter((f) => f.type.startsWith("image/"));
}

// Serialize the editor back to the markdown wire string. The mention node's
// `renderText` emits the `[@Name](agent:id)` token; hard breaks become a
// single newline and paragraphs are separated by a blank line.
function serialize(editor: {
  getText: (opts: {
    blockSeparator?: string;
    textSerializers?: Record<string, () => string>;
  }) => string;
}): string {
  return editor.getText({
    blockSeparator: "\n\n",
    textSerializers: { hardBreak: () => "\n" },
  });
}

// Build ProseMirror content from the markdown string: paragraphs split on
// blank lines, single newlines become hard breaks, and mention tokens become
// atomic `agentMention` nodes. The surrounding text is treated as literal
// (the composer is plain-text-with-chips, not a markdown WYSIWYG).
function toContent(value: string): JSONContent {
  if (!value) return { type: "doc", content: [{ type: "paragraph" }] };
  const paragraphs = value.split(/\n{2,}/);
  return {
    type: "doc",
    content: paragraphs.map((para) => {
      const inline: JSONContent[] = [];
      para.split("\n").forEach((line, lineIdx) => {
        if (lineIdx > 0) inline.push({ type: "hardBreak" });
        for (const seg of splitAgentMentions(line)) {
          if (seg.type === "mention") {
            inline.push({
              type: "agentMention",
              attrs: { id: seg.id, name: seg.name },
            });
          } else if (seg.text) {
            inline.push({ type: "text", text: seg.text });
          }
        }
      });
      return inline.length
        ? { type: "paragraph", content: inline }
        : { type: "paragraph" };
    }),
  };
}

export function CommentInput({
  value,
  onChange,
  onSubmit,
  onCancel,
  onBlur,
  onAddFiles,
  disabled = false,
  autoFocus = false,
  placeholder = "Write a comment… mention an agent with @name",
  compact = false,
  className,
}: Props) {
  const suggestion = useMemo(() => buildAgentMentionSuggestion(), []);
  const onAddFilesRef = useRef(onAddFiles);
  useEffect(() => {
    onAddFilesRef.current = onAddFiles;
  }, [onAddFiles]);
  // Latest serialized value the editor emitted, so external value changes
  // (reset after submit, edit hydration) can be told apart from the user's
  // own typing and not clobber the cursor mid-keystroke.
  const lastEmitted = useRef(value);

  const onSubmitRef = useRef(onSubmit);
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onSubmitRef.current = onSubmit;
    onCancelRef.current = onCancel;
  }, [onSubmit, onCancel]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        // Plain-text composer: keep document/paragraph/text/hardBreak plus
        // history + cursors; drop every rich node and mark so serialization
        // stays a faithful markdown string.
        heading: false,
        blockquote: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        codeBlock: false,
        code: false,
        horizontalRule: false,
        bold: false,
        italic: false,
        strike: false,
        underline: false,
        link: false,
      }),
      Placeholder.configure({ placeholder }),
      AgentMention.configure({ suggestion }),
    ],
    content: toContent(value),
    editable: !disabled,
    autofocus: autoFocus ? "end" : false,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: cn("rte-content rte-comment-content"),
      },
      handlePaste: (_view, event) => {
        const handler = onAddFilesRef.current;
        if (!handler) return false;
        const files = imageFilesFrom(event.clipboardData?.files);
        if (files.length === 0) return false;
        // Intercept image paste: hand the files to the form, don't insert
        // them into the plain-text composer.
        event.preventDefault();
        handler(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const handler = onAddFilesRef.current;
        if (!handler) return false;
        const files = imageFilesFrom(event.dataTransfer?.files);
        if (files.length === 0) return false;
        event.preventDefault();
        handler(files);
        return true;
      },
      handleKeyDown: (view, event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          onSubmitRef.current();
          return true;
        }
        if (event.key === "Escape") {
          // When the mention menu is open, let the suggestion plugin handle
          // Escape (it just closes the menu) instead of cancelling the form.
          const mentionActive = AgentMentionPluginKey.getState(
            view.state,
          )?.active;
          if (!mentionActive && onCancelRef.current) {
            event.preventDefault();
            onCancelRef.current();
            return true;
          }
        }
        return false;
      },
    },
    onUpdate({ editor }) {
      const next = serialize(editor);
      lastEmitted.current = next;
      onChange(next);
    },
    onBlur() {
      onBlur?.();
    },
  });

  // Sync external value into the editor (reset after submit, edit hydration).
  // Skip when it already matches what the editor emitted to avoid resetting
  // the selection while the user types.
  useEffect(() => {
    if (!editor) return;
    if (value === lastEmitted.current) return;
    lastEmitted.current = value;
    editor.commands.setContent(toContent(value), { emitUpdate: false });
  }, [value, editor]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled);
  }, [editor, disabled]);

  return (
    <div
      className={cn(
        "rte-root rte-comment-input",
        compact && "rte-comment-input-compact",
        className,
      )}
    >
      <EditorContent editor={editor} />
    </div>
  );
}
