"use client";

import { Check } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusIcon } from "@/components/ui/status-icon";
import type { IssueStatus } from "@/lib/validations/issue-schema";

import { STATUS_LABEL, STATUS_ORDER, toIconStatus } from "./issue-meta";

type Props = {
  value: IssueStatus;
  onChange: (next: IssueStatus) => void;
  disabled?: boolean;
};

export function StatusSelect({ value, onChange, disabled }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        className="inline-flex items-center gap-2 rounded-md border border-border/60 bg-transparent px-2 py-1 text-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
      >
        <StatusIcon status={toIconStatus(value)} />
        <span>{STATUS_LABEL[value]}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[10rem]">
        {STATUS_ORDER.map((status) => (
          <DropdownMenuItem
            key={status}
            onSelect={() => {
              if (status !== value) onChange(status);
            }}
            className="flex items-center gap-2"
          >
            <StatusIcon status={toIconStatus(status)} />
            <span className="flex-1">{STATUS_LABEL[status]}</span>
            {status === value ? <Check className="size-3.5" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
