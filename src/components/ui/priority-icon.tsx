import * as React from "react";

import { cn } from "@/lib/utils";

export type IssuePriority = "none" | "low" | "medium" | "high" | "urgent";

const PRIORITY_LABEL: Record<IssuePriority, string> = {
  none: "No priority",
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

const PRIORITY_TOKEN: Record<IssuePriority, string> = {
  none: "var(--priority-none)",
  low: "var(--priority-low)",
  medium: "var(--priority-medium)",
  high: "var(--priority-high)",
  urgent: "var(--priority-urgent)",
};

export interface PriorityIconProps extends React.SVGAttributes<SVGSVGElement> {
  priority: IssuePriority;
  size?: number;
}

/**
 * PriorityIcon — Linear-style priority bars.
 * Three ascending bars; filled according to priority level.
 * Urgent is an exclamation in a filled rounded square.
 */
export const PriorityIcon = React.forwardRef<
  SVGSVGElement,
  PriorityIconProps
>(({ priority, size = 14, className, ...props }, ref) => {
  const title = PRIORITY_LABEL[priority];
  const color = PRIORITY_TOKEN[priority];

  return (
    <svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      className={cn("shrink-0", className)}
      aria-label={title}
      role="img"
      {...props}
    >
      <title>{title}</title>
      {priority === "urgent" ? (
        <>
          <rect x="1" y="1" width="12" height="12" rx="3" fill={color} />
          <rect x="6.4" y="3.5" width="1.2" height="4.5" rx="0.6" fill="var(--primary-foreground)" />
          <rect x="6.4" y="9" width="1.2" height="1.5" rx="0.6" fill="var(--primary-foreground)" />
        </>
      ) : priority === "none" ? (
        <>
          <rect x="2" y="7" width="2" height="2" rx="0.5" fill={color} opacity="0.6" />
          <rect x="6" y="7" width="2" height="2" rx="0.5" fill={color} opacity="0.6" />
          <rect x="10" y="7" width="2" height="2" rx="0.5" fill={color} opacity="0.6" />
        </>
      ) : (
        <>
          <rect
            x="2"
            y="8"
            width="2.5"
            height="3.5"
            rx="0.5"
            fill={
              priority === "low" || priority === "medium" || priority === "high"
                ? color
                : "var(--muted)"
            }
          />
          <rect
            x="5.75"
            y="5.5"
            width="2.5"
            height="6"
            rx="0.5"
            fill={
              priority === "medium" || priority === "high"
                ? color
                : "var(--muted)"
            }
          />
          <rect
            x="9.5"
            y="3"
            width="2.5"
            height="8.5"
            rx="0.5"
            fill={priority === "high" ? color : "var(--muted)"}
          />
        </>
      )}
    </svg>
  );
});
PriorityIcon.displayName = "PriorityIcon";

export { PRIORITY_LABEL };
