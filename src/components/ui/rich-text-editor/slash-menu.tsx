"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useState,
  type ReactNode,
} from "react";
import {
  CheckSquare,
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Minus,
  Quote,
  Text,
} from "lucide-react";
import type { Editor, Range } from "@tiptap/core";

import { cn } from "@/lib/utils";

export type SlashItem = {
  title: string;
  description: string;
  icon: ReactNode;
  keywords?: string[];
  command: (props: { editor: Editor; range: Range }) => void;
};

export const DEFAULT_SLASH_ITEMS: SlashItem[] = [
  {
    title: "Text",
    description: "Plain paragraph",
    icon: <Text className="size-4" />,
    keywords: ["paragraph", "p"],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).setNode("paragraph").run(),
  },
  {
    title: "Heading 1",
    description: "Big section heading",
    icon: <Heading1 className="size-4" />,
    keywords: ["h1", "title"],
    command: ({ editor, range }) =>
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .setNode("heading", { level: 1 })
        .run(),
  },
  {
    title: "Heading 2",
    description: "Medium section heading",
    icon: <Heading2 className="size-4" />,
    keywords: ["h2"],
    command: ({ editor, range }) =>
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .setNode("heading", { level: 2 })
        .run(),
  },
  {
    title: "Heading 3",
    description: "Small section heading",
    icon: <Heading3 className="size-4" />,
    keywords: ["h3"],
    command: ({ editor, range }) =>
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .setNode("heading", { level: 3 })
        .run(),
  },
  {
    title: "Bullet list",
    description: "Unordered list",
    icon: <List className="size-4" />,
    keywords: ["ul", "unordered"],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).toggleBulletList().run(),
  },
  {
    title: "Numbered list",
    description: "Ordered list",
    icon: <ListOrdered className="size-4" />,
    keywords: ["ol", "ordered"],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).toggleOrderedList().run(),
  },
  {
    title: "To-do list",
    description: "Checkboxes you can tick off",
    icon: <CheckSquare className="size-4" />,
    keywords: ["task", "checkbox", "todo"],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).toggleTaskList().run(),
  },
  {
    title: "Quote",
    description: "Blockquote",
    icon: <Quote className="size-4" />,
    keywords: ["blockquote"],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).toggleBlockquote().run(),
  },
  {
    title: "Code block",
    description: "Fenced code block",
    icon: <Code className="size-4" />,
    keywords: ["pre", "snippet"],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).toggleCodeBlock().run(),
  },
  {
    title: "Divider",
    description: "Horizontal rule",
    icon: <Minus className="size-4" />,
    keywords: ["hr", "horizontal", "rule"],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).setHorizontalRule().run(),
  },
];

export type SlashMenuHandle = {
  onKeyDown: (event: KeyboardEvent) => boolean;
};

type SlashMenuProps = {
  items: SlashItem[];
  command: (item: SlashItem) => void;
};

export const SlashMenu = forwardRef<SlashMenuHandle, SlashMenuProps>(
  function SlashMenu({ items, command }, ref) {
    const [selected, setSelected] = useState(0);

    useEffect(() => {
      setSelected(0);
    }, [items]);

    const select = (index: number) => {
      const item = items[index];
      if (item) command(item);
    };

    useImperativeHandle(ref, () => ({
      onKeyDown: (event) => {
        if (event.key === "ArrowDown") {
          setSelected((s) => (s + 1) % Math.max(items.length, 1));
          return true;
        }
        if (event.key === "ArrowUp") {
          setSelected((s) =>
            (s - 1 + items.length) % Math.max(items.length, 1),
          );
          return true;
        }
        if (event.key === "Enter") {
          select(selected);
          return true;
        }
        return false;
      },
    }));

    if (items.length === 0) {
      return (
        <div className="rte-slash-menu">
          <p className="px-3 py-2 text-xs text-muted-foreground">No matches</p>
        </div>
      );
    }

    return (
      <div className="rte-slash-menu" role="listbox">
        {items.map((item, index) => (
          <button
            key={item.title}
            type="button"
            role="option"
            aria-selected={index === selected}
            onMouseDown={(e) => {
              e.preventDefault();
              select(index);
            }}
            onMouseEnter={() => setSelected(index)}
            className={cn(
              "flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
              index === selected
                ? "bg-accent text-accent-foreground"
                : "hover:bg-muted",
            )}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border/60 bg-background">
              {item.icon}
            </span>
            <span className="flex flex-col">
              <span className="font-medium leading-tight">{item.title}</span>
              <span className="text-xs text-muted-foreground">
                {item.description}
              </span>
            </span>
          </button>
        ))}
      </div>
    );
  },
);
