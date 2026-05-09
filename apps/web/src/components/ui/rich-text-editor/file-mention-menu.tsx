"use client";

import { File, Loader2 } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import { cn } from "@/lib/utils";

import type { FileMentionItem } from "./file-mention";

export type FileMentionMenuHandle = {
  onKeyDown: (event: KeyboardEvent) => boolean;
};

type Props = {
  items: FileMentionItem[];
  loading: boolean;
  query: string;
  command: (item: FileMentionItem) => void;
};

export const FileMentionMenu = forwardRef<FileMentionMenuHandle, Props>(
  function FileMentionMenu({ items, loading, query, command }, ref) {
    const [selected, setSelected] = useState(0);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      setSelected(0);
    }, [items]);

    // Keep the highlighted row visible when navigating with the keyboard.
    useEffect(() => {
      const list = containerRef.current;
      if (!list) return;
      const el = list.querySelector<HTMLElement>(
        `[data-index="${selected}"]`,
      );
      el?.scrollIntoView({ block: "nearest" });
    }, [selected]);

    const select = (index: number) => {
      const item = items[index];
      if (item) command(item);
    };

    useImperativeHandle(ref, () => ({
      onKeyDown: (event) => {
        if (items.length === 0) return false;
        if (event.key === "ArrowDown") {
          setSelected((s) => (s + 1) % items.length);
          return true;
        }
        if (event.key === "ArrowUp") {
          setSelected((s) => (s - 1 + items.length) % items.length);
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          select(selected);
          return true;
        }
        return false;
      },
    }));

    if (loading) {
      return (
        <div className="rte-mention-menu">
          <p className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" /> Searching files…
          </p>
        </div>
      );
    }

    if (items.length === 0) {
      return (
        <div className="rte-mention-menu">
          <p className="px-3 py-2 text-xs text-muted-foreground">
            {query ? `No files match "${query}"` : "Type to search files…"}
          </p>
        </div>
      );
    }

    return (
      <div ref={containerRef} className="rte-mention-menu" role="listbox">
        {items.map((item, index) => (
          <button
            key={item.path}
            type="button"
            role="option"
            data-index={index}
            aria-selected={index === selected}
            onMouseDown={(e) => {
              e.preventDefault();
              select(index);
            }}
            onMouseEnter={() => setSelected(index)}
            className={cn(
              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
              index === selected
                ? "bg-accent text-accent-foreground"
                : "hover:bg-muted",
            )}
            title={item.path}
          >
            <File className="size-4 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium leading-tight">
                {item.name}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {item.path}
              </span>
            </span>
          </button>
        ))}
      </div>
    );
  },
);
