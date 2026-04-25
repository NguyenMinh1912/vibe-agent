"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { PriorityIcon, StatusIcon } from "@/components/ui";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import { cn } from "@/lib/utils";

import { dbPriorityToIcon, dbStatusToIcon } from "./issue-display";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

export function IssueRow({ issue }: { issue: IssueDTO }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const active = searchParams.get("issue") === issue.id;

  function open() {
    const params = new URLSearchParams(searchParams.toString());
    params.set("issue", issue.id);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  return (
    <button
      type="button"
      onClick={open}
      className={cn(
        "flex w-full items-center gap-3 border-b border-border/40 px-3 py-2 text-left text-sm transition-colors",
        "hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        "last:border-b-0",
        active && "bg-muted/60",
      )}
    >
      <StatusIcon status={dbStatusToIcon(issue.status)} />
      <span className="flex-1 truncate">{issue.title}</span>
      <PriorityIcon
        priority={dbPriorityToIcon(issue.priority)}
        className="text-muted-foreground"
      />
      <span className="w-12 shrink-0 text-right text-xs text-muted-foreground">
        {dateFormat.format(new Date(issue.updatedAt))}
      </span>
    </button>
  );
}
