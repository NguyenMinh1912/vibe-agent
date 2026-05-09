"use client";

import { Bot } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const AGENT_ICONS = [
  "🤖", "🧠", "💡", "🔍", "⚡", "🛡️", "🔧", "🎯",
  "📝", "🚀", "🌟", "🐉", "🦁", "🦊", "🧩", "🎨",
  "🔮", "🏆", "🎓", "🔬", "🧪", "⚙️", "🎭", "🦅",
  "🌍", "💫", "🎸", "🦋", "🐺", "🌈",
];

type Props = {
  value: string | null;
  onChange: (icon: string | null) => void;
  disabled?: boolean;
};

export function AgentIconPicker({ value, onChange, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="outline"
        size="icon"
        disabled={disabled}
        className="size-9 shrink-0 text-lg"
        aria-label="Choose agent icon"
        onClick={() => setOpen((prev) => !prev)}
      >
        {value ? (
          <span>{value}</span>
        ) : (
          <Bot className="size-4 text-muted-foreground" />
        )}
      </Button>

      {open ? (
        <div className="absolute left-0 top-10 z-50 w-64 rounded-md border border-border bg-popover p-2 shadow-md">
          <div className="grid grid-cols-6 gap-1">
            <button
              type="button"
              onClick={() => { onChange(null); setOpen(false); }}
              className={cn(
                "flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors",
                "hover:bg-muted hover:text-foreground",
                !value && "bg-muted ring-1 ring-ring",
              )}
              aria-label="Default icon"
            >
              <Bot className="size-4" />
            </button>
            {AGENT_ICONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => { onChange(emoji); setOpen(false); }}
                className={cn(
                  "flex size-9 items-center justify-center rounded-md text-lg transition-colors",
                  "hover:bg-muted",
                  value === emoji && "bg-muted ring-1 ring-ring",
                )}
                aria-label={`Select ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AgentIconDisplay({
  icon,
  className,
}: {
  icon: string | null;
  className?: string;
}) {
  if (icon) {
    return (
      <span
        className={cn(
          "flex shrink-0 items-center justify-center text-lg leading-none",
          className,
        )}
      >
        {icon}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center",
        className,
      )}
    >
      <Bot className="size-4 text-muted-foreground" />
    </span>
  );
}
