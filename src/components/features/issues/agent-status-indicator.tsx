import { CheckCircle2, CircleDashed, Loader2, OctagonX, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import type { IssueAgentSnapshot } from "@/lib/validations/issue-schema";
import type { AgentRunStatus } from "@/lib/validations/session-schema";

const STATUS_META: Record<
  AgentRunStatus,
  {
    label: string;
    Icon: typeof CheckCircle2;
    className: string;
    spin?: boolean;
  }
> = {
  idle: { label: "Agent idle", Icon: CircleDashed, className: "text-muted-foreground" },
  running: {
    label: "Agent running",
    Icon: Loader2,
    className: "text-sky-500",
    spin: true,
  },
  succeeded: {
    label: "Agent finished",
    Icon: CheckCircle2,
    className: "text-emerald-500",
  },
  failed: { label: "Agent failed", Icon: XCircle, className: "text-destructive" },
  cancelled: {
    label: "Agent cancelled",
    Icon: OctagonX,
    className: "text-muted-foreground",
  },
};

// Compact agent status + current task pill shown on issue list rows.
// Renders nothing when the issue has never had an agent run, since
// that's the bulk of issues and we want the row to stay quiet.
export function AgentStatusIndicator({
  agent,
  className,
}: {
  agent: IssueAgentSnapshot | null;
  className?: string;
}) {
  if (!agent) return null;
  if (agent.status === "idle" && !agent.currentTask) return null;
  const meta = STATUS_META[agent.status];
  const Icon = meta.Icon;
  const showTask = agent.status === "running" && agent.currentTask;
  const title = agent.currentTask
    ? `${meta.label} — ${agent.currentTask}`
    : meta.label;
  return (
    <span
      title={title}
      className={cn(
        "flex min-w-0 shrink items-center gap-1 text-xs",
        meta.className,
        className,
      )}
    >
      <Icon
        className={cn("size-3.5 shrink-0", meta.spin && "animate-spin")}
        aria-hidden="true"
      />
      {showTask ? (
        <span className="truncate">{agent.currentTask}</span>
      ) : (
        <span className="sr-only">{meta.label}</span>
      )}
    </span>
  );
}
