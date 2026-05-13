import { cn } from "@/lib/utils";
import type { CicdRunStatus } from "@/lib/validations/ci-cd-schema";

const COLORS: Record<CicdRunStatus, string> = {
  pending: "bg-muted text-muted-foreground",
  running: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  success: "bg-green-500/15 text-green-700 dark:text-green-300",
  failed: "bg-red-500/15 text-red-700 dark:text-red-300",
  cancelled: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
};

const LABEL: Record<CicdRunStatus, string> = {
  pending: "Pending",
  running: "Running",
  success: "Success",
  failed: "Failed",
  cancelled: "Cancelled",
};

export function RunStatusBadge({ status }: { status: CicdRunStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded px-2 py-0.5 text-xs font-medium",
        COLORS[status],
      )}
    >
      {LABEL[status]}
    </span>
  );
}
