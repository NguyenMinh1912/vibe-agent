"use client";

import { Columns2, Columns3, Columns4, LayoutGrid, Square } from "lucide-react";

import { cn } from "@/lib/utils";

export type StreamColumns = "1" | "2" | "3" | "4" | "auto";

export const STREAM_COLUMNS_STORAGE_KEY = "vibe-agent:issues-stream-columns";
export const DEFAULT_STREAM_COLUMNS: StreamColumns = "auto";

const OPTIONS: { value: StreamColumns; label: string; Icon: typeof Square }[] = [
  { value: "1", label: "1 column", Icon: Square },
  { value: "2", label: "2 columns", Icon: Columns2 },
  { value: "3", label: "3 columns", Icon: Columns3 },
  { value: "4", label: "4 columns", Icon: Columns4 },
  { value: "auto", label: "Auto", Icon: LayoutGrid },
];

export function parseStreamColumns(value: string | null): StreamColumns {
  switch (value) {
    case "1":
    case "2":
    case "3":
    case "4":
    case "auto":
      return value;
    default:
      return DEFAULT_STREAM_COLUMNS;
  }
}

export function StreamColumnsToggle({
  value,
  onChange,
}: {
  value: StreamColumns;
  onChange: (next: StreamColumns) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Cards per row"
      className="inline-flex h-8 items-center rounded-md bg-muted/40 p-1"
    >
      {OPTIONS.map((opt) => {
        const active = opt.value === value;
        const Icon = opt.Icon;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={opt.label}
            onClick={() => onChange(opt.value)}
            className={cn(
              "inline-flex h-6 items-center gap-1 rounded-sm px-2 text-xs font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3.5" />
            {opt.value === "auto" ? "Auto" : opt.value}
          </button>
        );
      })}
    </div>
  );
}
