"use client";

import { FileText, MessageSquare, TerminalSquare } from "lucide-react";

import { cn } from "@/lib/utils";

import type { IssueCardTab } from "./use-issue-card-tab";

const OPTIONS: {
  value: IssueCardTab;
  label: string;
  Icon: typeof FileText;
}[] = [
  { value: "details", label: "Details", Icon: FileText },
  { value: "comments", label: "Comments", Icon: MessageSquare },
  { value: "sessions", label: "Sessions", Icon: TerminalSquare },
];

export function IssueCardTabToggle({
  value,
  onChange,
}: {
  value: IssueCardTab;
  onChange: (next: IssueCardTab) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Default tab"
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
            title={`Default tab: ${opt.label}`}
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
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
