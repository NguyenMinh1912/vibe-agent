"use client";

import type { Editor } from "@tiptap/core";
import {
  Bold,
  Code,
  Italic,
  Link as LinkIcon,
  Strikethrough,
  Underline,
} from "lucide-react";

import { cn } from "@/lib/utils";

type Props = {
  editor: Editor;
};

type ToolbarButton = {
  label: string;
  icon: React.ReactNode;
  isActive: () => boolean;
  run: () => void;
};

export function BubbleToolbar({ editor }: Props) {
  const buttons: ToolbarButton[] = [
    {
      label: "Bold",
      icon: <Bold className="size-3.5" />,
      isActive: () => editor.isActive("bold"),
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: "Italic",
      icon: <Italic className="size-3.5" />,
      isActive: () => editor.isActive("italic"),
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: "Underline",
      icon: <Underline className="size-3.5" />,
      isActive: () => editor.isActive("underline"),
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      label: "Strikethrough",
      icon: <Strikethrough className="size-3.5" />,
      isActive: () => editor.isActive("strike"),
      run: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      label: "Inline code",
      icon: <Code className="size-3.5" />,
      isActive: () => editor.isActive("code"),
      run: () => editor.chain().focus().toggleCode().run(),
    },
    {
      label: "Link",
      icon: <LinkIcon className="size-3.5" />,
      isActive: () => editor.isActive("link"),
      run: () => {
        const previous = editor.getAttributes("link").href as string | undefined;
        const url = window.prompt("Link URL", previous ?? "https://");
        if (url === null) return;
        if (url === "") {
          editor.chain().focus().extendMarkRange("link").unsetLink().run();
          return;
        }
        editor
          .chain()
          .focus()
          .extendMarkRange("link")
          .setLink({ href: url })
          .run();
      },
    },
  ];

  return (
    <div className="rte-bubble">
      {buttons.map((b) => (
        <button
          key={b.label}
          type="button"
          aria-label={b.label}
          title={b.label}
          onMouseDown={(e) => {
            e.preventDefault();
            b.run();
          }}
          className={cn(
            "inline-flex size-7 items-center justify-center rounded-sm transition-colors",
            b.isActive()
              ? "bg-accent text-accent-foreground"
              : "hover:bg-muted",
          )}
        >
          {b.icon}
        </button>
      ))}
    </div>
  );
}
