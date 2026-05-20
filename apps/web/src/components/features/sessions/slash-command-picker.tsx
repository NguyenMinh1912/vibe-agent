"use client";

import { Slash } from "lucide-react";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

import type { SlashCommandSpec } from "./slash-commands";

type Props = {
  commands: SlashCommandSpec[];
  highlighted: number;
  onHighlight: (index: number) => void;
  onSelect: (command: SlashCommandSpec) => void;
};

export function SlashCommandPicker({
  commands,
  highlighted,
  onHighlight,
  onSelect,
}: Props) {
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const item = list.children[highlighted] as HTMLElement | undefined;
    item?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);

  return (
    <div
      className={cn(
        "absolute left-0 right-0 bottom-full z-20 mb-1 max-h-64 overflow-hidden rounded-md border border-border bg-popover shadow-md",
      )}
      onMouseDown={(e) => e.preventDefault()}
    >
      {commands.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          No matching commands
        </p>
      ) : (
        <ul ref={listRef} className="max-h-64 overflow-y-auto py-1">
          {commands.map((cmd, index) => (
            <li
              key={cmd.name}
              role="option"
              aria-selected={index === highlighted}
              className={cn(
                "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm",
                index === highlighted
                  ? "bg-accent text-accent-foreground"
                  : "hover:bg-accent/60",
              )}
              onMouseEnter={() => onHighlight(index)}
              onClick={() => onSelect(cmd)}
            >
              <Slash className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="font-mono text-xs font-medium">
                /{cmd.name}
                {cmd.argumentHint ? (
                  <span className="ml-1 font-normal text-muted-foreground">
                    {cmd.argumentHint}
                  </span>
                ) : null}
              </span>
              <span className="ml-auto truncate text-xs text-muted-foreground">
                {cmd.description}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
