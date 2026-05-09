"use client";

import { useEffect, useMemo } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import { marked } from "marked";

import { cn } from "@/lib/utils";

type Props = {
  /** Raw markdown source to render. */
  content: string;
  className?: string;
};

const markedOptions = { gfm: true, breaks: false } as const;

function markdownToHtml(markdown: string): string {
  if (!markdown.trim()) return "";
  return marked.parse(markdown, markedOptions) as string;
}

/**
 * Read-only Tiptap renderer for markdown — keeps display typography in
 * sync with the rich-text editor used elsewhere.
 */
export function TiptapMarkdown({ content, className }: Props) {
  const html = useMemo(() => markdownToHtml(content), [content]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: { HTMLAttributes: { class: "rte-code-block" } },
        link: {
          openOnClick: true,
          autolink: true,
          HTMLAttributes: {
            class: "rte-link",
            rel: "noopener noreferrer",
            target: "_blank",
          },
        },
      }),
      TaskList.configure({ HTMLAttributes: { class: "rte-task-list" } }),
      TaskItem.configure({
        nested: true,
        HTMLAttributes: { class: "rte-task-item" },
      }),
    ],
    content: html,
    editable: false,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: "rte-content" },
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (editor.getHTML() === html) return;
    editor.commands.setContent(html, { emitUpdate: false });
  }, [editor, html]);

  if (!editor) {
    return (
      <div className={cn("rte-root rte-readonly", className)} aria-busy />
    );
  }

  return (
    <div className={cn("rte-root rte-readonly", className)}>
      <EditorContent editor={editor} />
    </div>
  );
}
