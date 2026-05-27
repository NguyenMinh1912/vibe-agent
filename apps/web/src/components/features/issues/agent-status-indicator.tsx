import { cn } from "@/lib/utils";
import type { IssueAgentSnapshot } from "@/lib/validations/issue-schema";

import { AGENT_STATUS_META } from "../sessions/agent-status-meta";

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
  const meta = AGENT_STATUS_META[agent.status];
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
