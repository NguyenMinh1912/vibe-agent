import type { IssuePriority as IconPriority } from "@/components/ui/priority-icon";
import type { IssueStatus as IconStatus } from "@/components/ui/status-icon";
import type {
  IssuePriority,
  IssueStatus,
} from "@/lib/validations/issue-schema";

export const STATUS_LABEL: Record<IssueStatus, string> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In Progress",
  done: "Done",
  cancelled: "Cancelled",
};

export const PRIORITY_LABEL: Record<IssuePriority, string> = {
  no_priority: "No priority",
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const STATUS_ORDER: IssueStatus[] = [
  "backlog",
  "todo",
  "in_progress",
  "done",
  "cancelled",
];

export const PRIORITY_ORDER: IssuePriority[] = [
  "no_priority",
  "urgent",
  "high",
  "medium",
  "low",
];

export function toIconStatus(s: IssueStatus): IconStatus {
  return s === "cancelled" ? "canceled" : s;
}

export function toIconPriority(p: IssuePriority): IconPriority {
  return p === "no_priority" ? "none" : p;
}
