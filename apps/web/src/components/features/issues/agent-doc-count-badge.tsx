import { FileText } from "lucide-react";

import { cn } from "@/lib/utils";

// Compact "N agent docs" pill shown on issue cards (list row + kanban).
// Renders nothing when the issue has no agent context docs, keeping the
// card quiet for the common case. Counts above 99 collapse to "99+".
export function AgentDocCountBadge({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  if (!count || count <= 0) return null;
  const label = count > 99 ? "99+" : String(count);
  return (
    <span
      title={`${count} agent doc${count === 1 ? "" : "s"}`}
      aria-label={`${count} agent doc${count === 1 ? "" : "s"}`}
      className={cn(
        "flex shrink-0 items-center gap-0.5 rounded bg-muted px-1 py-0.5 text-xs text-muted-foreground",
        className,
      )}
    >
      <FileText className="size-3 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}
