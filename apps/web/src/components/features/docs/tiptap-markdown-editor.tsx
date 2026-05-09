"use client";

import { useMemo, useRef } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { marked } from "marked";
import TurndownService from "turndown";

import { BubbleToolbar } from "@/components/ui/rich-text-editor/bubble-toolbar";
import { buildExtensions } from "@/components/ui/rich-text-editor/extensions";
import { buildSlashSuggestion } from "@/components/ui/rich-text-editor/suggestions";
import { cn } from "@/lib/utils";

import { BlockHandle } from "./block-handle";

type Props = {
  /** Initial markdown source. Treated as the source of truth for the
   *  first render only — subsequent updates flow through `onChange`. */
  initialMarkdown: string;
  onChange: (markdown: string) => void;
  className?: string;
};

const markedOptions = { gfm: true, breaks: false } as const;

function buildTurndown(): TurndownService {
  const td = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "_",
  });
  // Task lists round-trip: TipTap's TaskList renders `<ul data-type="taskList">`
  // with `<li data-type="taskItem">` containing a `<label><input type=checkbox></label>`.
  // Translate those back to the GFM `- [ ]` / `- [x]` form.
  td.addRule("taskListItem", {
    filter: (node) =>
      node.nodeName === "LI" &&
      (node as HTMLElement).getAttribute("data-type") === "taskItem",
    replacement: (content, node) => {
      const checkbox = (node as HTMLElement).querySelector(
        'input[type="checkbox"]',
      );
      const checked = checkbox?.hasAttribute("checked")
        ? "x"
        : checkbox?.getAttribute("data-checked") === "true"
          ? "x"
          : " ";
      const text = content.replace(/^\s+|\s+$/g, "");
      return `- [${checked}] ${text}\n`;
    },
  });
  td.addRule("taskList", {
    filter: (node) =>
      node.nodeName === "UL" &&
      (node as HTMLElement).getAttribute("data-type") === "taskList",
    replacement: (content) => `\n${content}\n`,
  });
  return td;
}

function markdownToHtml(markdown: string): string {
  if (!markdown.trim()) return "";
  return marked.parse(markdown, markedOptions) as string;
}

export function TiptapMarkdownEditor({
  initialMarkdown,
  onChange,
  className,
}: Props) {
  const initialHtml = useMemo(
    () => markdownToHtml(initialMarkdown),
    [initialMarkdown],
  );
  // Lazy-init the turndown instance (it carries internal state for rules).
  const turndown = useMemo(() => buildTurndown(), []);
  const slashSuggestion = useMemo(() => buildSlashSuggestion(), []);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const editor = useEditor({
    extensions: buildExtensions({
      placeholder: "Type '/' for commands, or just start writing…",
      slashSuggestion,
      placeholderOnlyCurrent: true,
    }),
    content: initialHtml,
    editable: true,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: "rte-content" },
    },
    onUpdate({ editor }) {
      const md = turndown.turndown(editor.getHTML());
      onChange(md);
    },
  });

  if (!editor) {
    return (
      <div className={cn("rte-root rte-doc-editor", className)} aria-busy />
    );
  }

  return (
    <div
      ref={wrapperRef}
      className={cn("rte-root rte-doc-editor", className)}
    >
      <BubbleMenu
        editor={editor}
        options={{ placement: "top" }}
        shouldShow={({ editor, from, to }) => {
          if (!editor.isEditable) return false;
          if (from === to) return false;
          if (editor.isActive("codeBlock")) return false;
          return true;
        }}
      >
        <BubbleToolbar editor={editor} />
      </BubbleMenu>
      <BlockHandle editor={editor} containerRef={wrapperRef} />
      <EditorContent editor={editor} />
    </div>
  );
}
