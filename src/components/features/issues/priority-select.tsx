"use client";

import { Check } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PriorityIcon } from "@/components/ui/priority-icon";
import type { IssuePriority } from "@/lib/validations/issue-schema";

import { PRIORITY_LABEL, PRIORITY_ORDER, toIconPriority } from "./issue-meta";

type Props = {
  value: IssuePriority;
  onChange: (next: IssuePriority) => void;
  disabled?: boolean;
};

export function PrioritySelect({ value, onChange, disabled }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        className="inline-flex items-center gap-2 rounded-md border border-border/60 bg-transparent px-2 py-1 text-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
      >
        <PriorityIcon priority={toIconPriority(value)} />
        <span>{PRIORITY_LABEL[value]}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[10rem]">
        {PRIORITY_ORDER.map((priority) => (
          <DropdownMenuItem
            key={priority}
            onSelect={() => {
              if (priority !== value) onChange(priority);
            }}
            className="flex items-center gap-2"
          >
            <PriorityIcon priority={toIconPriority(priority)} />
            <span className="flex-1">{PRIORITY_LABEL[priority]}</span>
            {priority === value ? <Check className="size-3.5" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
