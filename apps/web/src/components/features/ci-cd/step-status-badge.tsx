import { cn } from "@/lib/utils";
import type { CicdStepStatus } from "@/lib/validations/ci-cd-schema";

const COLORS: Record<CicdStepStatus, string> = {
  pending: "bg-muted text-muted-foreground",
  running: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  success: "bg-green-500/15 text-green-700 dark:text-green-300",
  failed: "bg-red-500/15 text-red-700 dark:text-red-300",
  skipped: "bg-muted text-muted-foreground",
  cancelled: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
};

const LABEL: Record<CicdStepStatus, string> = {
  pending: "Pending",
  running: "Running",
  success: "Success",
  failed: "Failed",
  skipped: "Skipped",
  cancelled: "Cancelled",
};

export function StepStatusBadge({ status }: { status: CicdStepStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide",
        COLORS[status],
      )}
    >
      {LABEL[status]}
    </span>
  );
}
