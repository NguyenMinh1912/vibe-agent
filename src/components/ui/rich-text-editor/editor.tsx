"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  EditorContent,
  ReactRenderer,
  useEditor,
  type Editor,
} from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import type {
  SuggestionKeyDownProps,
  SuggestionProps,
} from "@tiptap/suggestion";

import { cn } from "@/lib/utils";

import { buildExtensions } from "./extensions";
import {
  DEFAULT_SLASH_ITEMS,
  SlashMenu,
  type SlashItem,
  type SlashMenuHandle,
} from "./slash-menu";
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
}: RichTextEditorProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);

  const suggestion = useMemo(() => buildSlashSuggestion(), []);

  const editor = useEditor({
    extensions: buildExtensions({ placeholder, suggestion }),
    content: toEditorContent(value),
    editable,
    autofocus: autoFocus ? "end" : false,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: cn("rte-content", contentClassName),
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

/** Build the suggestion config for the slash command, including the menu render lifecycle. */
function buildSlashSuggestion() {
  return {
    items: ({ query }: { query: string; editor: Editor }) =>
      DEFAULT_SLASH_ITEMS.filter((item) =>
        [item.title, ...(item.keywords ?? [])]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    render: () => {
      let component: ReactRenderer<SlashMenuHandle> | null = null;
      let popup: HTMLDivElement | null = null;
      let scrollHandler: (() => void) | null = null;
      let pointerGuard: ((e: PointerEvent) => void) | null = null;
      let keyGuard: ((e: KeyboardEvent) => void) | null = null;

      function position(props: SuggestionProps<SlashItem>) {
        if (!popup) return;
        const rect = props.clientRect?.();
        if (!rect) return;
        const margin = 6;
        const popupRect = popup.getBoundingClientRect();
        const viewportH = window.innerHeight;
        const viewportW = window.innerWidth;

        let top = rect.bottom + margin;
        if (top + popupRect.height > viewportH - 8) {
          top = Math.max(8, rect.top - popupRect.height - margin);
        }
        let left = rect.left;
        if (left + popupRect.width > viewportW - 8) {
          left = Math.max(8, viewportW - popupRect.width - 8);
        }
        popup.style.top = `${top}px`;
        popup.style.left = `${left}px`;
      }

      return {
        onStart: (props: SuggestionProps<SlashItem>) => {
          component = new ReactRenderer(SlashMenu, {
            props: {
              items: props.items,
              command: (item: SlashItem) => props.command(item),
            },
            editor: props.editor,
          });
          popup = document.createElement("div");
          popup.className = "rte-slash-popper";
          popup.appendChild(component.element);
          document.body.appendChild(popup);
          position(props);
          scrollHandler = () => position(props);
          window.addEventListener("scroll", scrollHandler, true);
          window.addEventListener("resize", scrollHandler);

          // Popup is in document.body, so a containing Radix Dialog/Sheet would
          // otherwise dismiss on clicks here and on Escape before ProseMirror.
          pointerGuard = (e) => {
            if (popup && e.target instanceof Node && popup.contains(e.target)) {
              e.stopPropagation();
            }
          };
          keyGuard = (e) => {
            if (e.key === "Escape" || e.key === "Esc") {
              e.preventDefault();
            }
          };
          window.addEventListener("pointerdown", pointerGuard, true);
          window.addEventListener("keydown", keyGuard, true);
        },
        onUpdate: (props: SuggestionProps<SlashItem>) => {
          component?.updateProps({
            items: props.items,
            command: (item: SlashItem) => props.command(item),
          });
          position(props);
        },
        onKeyDown: (props: SuggestionKeyDownProps) => {
          if (props.event.key === "Escape") {
            popup?.remove();
            return true;
          }
          return component?.ref?.onKeyDown(props.event) ?? false;
        },
        onExit: () => {
          if (scrollHandler) {
            window.removeEventListener("scroll", scrollHandler, true);
            window.removeEventListener("resize", scrollHandler);
            scrollHandler = null;
          }
          if (pointerGuard) {
            window.removeEventListener("pointerdown", pointerGuard, true);
            pointerGuard = null;
          }
          if (keyGuard) {
            window.removeEventListener("keydown", keyGuard, true);
            keyGuard = null;
          }
          popup?.remove();
          popup = null;
          component?.destroy();
          component = null;
        },
      };
    },
  };
}
