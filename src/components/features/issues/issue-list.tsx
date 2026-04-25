import Link from "next/link";

import { PriorityIcon } from "@/components/ui/priority-icon";
import { StatusIcon } from "@/components/ui/status-icon";
import type { IssueDTO } from "@/lib/validations/issue-schema";

import { toIconPriority, toIconStatus } from "./issue-meta";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

export function IssueList({ issues }: { issues: IssueDTO[] }) {
  return (
    <ul className="divide-y divide-border/60 rounded-lg border border-border/60 bg-background">
      {issues.map((issue) => (
        <li key={issue.id}>
          <Link
            href={`/issues/${issue.id}`}
            className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
          >
            <PriorityIcon priority={toIconPriority(issue.priority)} />
            <StatusIcon status={toIconStatus(issue.status)} />
            <span className="flex-1 truncate text-sm">{issue.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {dateFormat.format(new Date(issue.createdAt))}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
