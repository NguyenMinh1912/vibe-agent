import {
  CheckCircle2,
  CircleDashed,
  Loader2,
  OctagonX,
  XCircle,
} from "lucide-react";

import type { AgentRunStatus } from "@/lib/validations/session-schema";

export type AgentStatusMeta = {
  label: string;
  Icon: typeof CheckCircle2;
  /** Text/icon color class for this status. */
  className: string;
  /** Whether the icon should spin (running). */
  spin?: boolean;
};

// Single source of truth for how each agent run status is rendered. Shared
// by the issue-list AgentStatusIndicator and the session status line so the
// icon/label/color stay consistent across surfaces.
export const AGENT_STATUS_META: Record<AgentRunStatus, AgentStatusMeta> = {
  idle: {
    label: "Agent idle",
    Icon: CircleDashed,
    className: "text-muted-foreground",
  },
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
  failed: {
    label: "Agent failed",
    Icon: XCircle,
    className: "text-destructive",
  },
  cancelled: {
    label: "Agent cancelled",
    Icon: OctagonX,
    className: "text-muted-foreground",
  },
};
