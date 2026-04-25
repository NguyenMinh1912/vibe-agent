import type { BadgeProps } from "@/components/ui/badge";
import type { SessionStatus } from "@/lib/validations/session-schema";

export function statusBadgeVariant(
  status: SessionStatus,
): NonNullable<BadgeProps["variant"]> {
  switch (status) {
    case "running":
      return "success";
    case "pending":
      return "info";
    case "stopped":
      return "muted";
    case "done":
      return "secondary";
  }
}
