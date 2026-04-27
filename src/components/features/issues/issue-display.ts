import type {
  IssuePriority as IconPriority,
  IssueStatus as IconStatus,
} from "@/components/ui";
import type {
  IssuePriority,
  IssueStatus,
} from "@/lib/validations/issue-schema";

// DB stores "cancelled" (UK) but the icon component uses "canceled" (US).
export function dbStatusToIcon(status: IssueStatus): IconStatus {
  return status === "cancelled" ? "canceled" : status;
}

// DB stores "no_priority" but the icon component uses "none".
export function dbPriorityToIcon(priority: IssuePriority): IconPriority {
  return priority === "no_priority" ? "none" : priority;
}

export const STATUS_LABEL_DB: Record<IssueStatus, string> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
  cancelled: "Cancelled",
};

export const PRIORITY_LABEL_DB: Record<IssuePriority, string> = {
  no_priority: "No priority",
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const STATUS_OPTIONS: IssueStatus[] = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "cancelled",
];

export const PRIORITY_OPTIONS: IssuePriority[] = [
  "no_priority",
  "urgent",
  "high",
  "medium",
  "low",
];
