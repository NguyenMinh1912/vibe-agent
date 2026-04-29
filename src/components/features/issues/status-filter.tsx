"use client";

import { ListFilter, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusIcon } from "@/components/ui/status-icon";
import type { IssueStatus } from "@/lib/validations/issue-schema";

import {
  STATUS_LABEL_DB,
  STATUS_OPTIONS,
  dbStatusToIcon,
} from "./issue-display";

export function StatusFilter({
  selected,
  onChange,
}: {
  selected: ReadonlySet<IssueStatus>;
  onChange: (next: Set<IssueStatus>) => void;
}) {
  const count = selected.size;

  function toggle(status: IssueStatus) {
    const next = new Set(selected);
    if (next.has(status)) next.delete(status);
    else next.add(status);
    onChange(next);
  }

  function clear() {
    onChange(new Set());
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1.5"
        >
          <ListFilter className="size-3.5" />
          Status
          {count > 0 ? (
            <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium text-primary-foreground">
              {count}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[12rem]">
        <DropdownMenuLabel>Filter by status</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {STATUS_OPTIONS.map((status) => (
          <DropdownMenuCheckboxItem
            key={status}
            checked={selected.has(status)}
            onCheckedChange={() => toggle(status)}
            onSelect={(e) => e.preventDefault()}
          >
            <span className="flex items-center gap-2">
              <StatusIcon status={dbStatusToIcon(status)} />
              {STATUS_LABEL_DB[status]}
            </span>
          </DropdownMenuCheckboxItem>
        ))}
        {count > 0 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={clear}>
              <X />
              Clear filter
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
