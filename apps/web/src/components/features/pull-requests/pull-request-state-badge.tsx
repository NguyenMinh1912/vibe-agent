import {
  CircleDot,
  GitMerge,
  GitPullRequestClosed,
  GitPullRequestDraft,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { PullRequestStateDTO } from "@/lib/validations/pull-request-schema";

const STATE_CONFIG: Record<
  PullRequestStateDTO,
  {
    label: string;
    variant: "success" | "destructive" | "info" | "muted";
    Icon: typeof CircleDot;
  }
> = {
  open: { label: "Open", variant: "success", Icon: CircleDot },
  draft: { label: "Draft", variant: "muted", Icon: GitPullRequestDraft },
  merged: { label: "Merged", variant: "info", Icon: GitMerge },
  closed: { label: "Closed", variant: "destructive", Icon: GitPullRequestClosed },
};

export function PullRequestStateBadge({ state }: { state: PullRequestStateDTO }) {
  const cfg = STATE_CONFIG[state];
  const Icon = cfg.Icon;
  return (
    <Badge variant={cfg.variant}>
      <Icon />
      {cfg.label}
    </Badge>
  );
}
