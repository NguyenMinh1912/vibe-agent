import * as React from "react";

import { cn } from "@/lib/utils";

export type IssueStatus =
  | "backlog"
  | "todo"
  | "in_progress"
  | "in_review"
  | "done"
  | "canceled";

const STATUS_LABEL: Record<IssueStatus, string> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
  canceled: "Canceled",
};

const STATUS_TOKEN: Record<IssueStatus, string> = {
  backlog: "var(--status-backlog)",
  todo: "var(--status-todo)",
  in_progress: "var(--status-in-progress)",
  in_review: "var(--status-in-review)",
  done: "var(--status-done)",
  canceled: "var(--status-canceled)",
};

export interface StatusIconProps extends React.SVGAttributes<SVGSVGElement> {
  status: IssueStatus;
  size?: number;
}

/**
 * StatusIcon — Linear-style circular progress indicator for issue/session state.
 *
 *   backlog      dashed empty circle
 *   todo         empty circle
 *   in_progress  half-filled pie
 *   in_review    three-quarter-filled pie
 *   done         filled circle with check
 *   canceled     filled muted circle with X
 */
export const StatusIcon = React.forwardRef<SVGSVGElement, StatusIconProps>(
  ({ status, size = 14, className, ...props }, ref) => {
    const color = STATUS_TOKEN[status];
    const title = STATUS_LABEL[status];
    const r = 6;
    const cx = 7;
    const cy = 7;
    const C = 2 * Math.PI * r;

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
        {status === "backlog" && (
          <circle
            cx={cx}
            cy={cy}
            r={r}
            stroke={color}
            strokeWidth={1.5}
            strokeDasharray="2 2"
          />
        )}
        {status === "todo" && (
          <circle
            cx={cx}
            cy={cy}
            r={r}
            stroke={color}
            strokeWidth={1.5}
          />
        )}
        {status === "in_progress" && (
          <>
            <circle cx={cx} cy={cy} r={r} stroke={color} strokeWidth={1.5} />
            <circle
              cx={cx}
              cy={cy}
              r={r / 2}
              stroke={color}
              strokeWidth={r}
              strokeDasharray={`${C * 0.25 * 0.5} ${C}`}
              transform="rotate(-90 7 7)"
            />
          </>
        )}
        {status === "in_review" && (
          <>
            <circle cx={cx} cy={cy} r={r} stroke={color} strokeWidth={1.5} />
            <circle
              cx={cx}
              cy={cy}
              r={r / 2}
              stroke={color}
              strokeWidth={r}
              strokeDasharray={`${C * 0.75 * 0.5} ${C}`}
              transform="rotate(-90 7 7)"
            />
          </>
        )}
        {status === "done" && (
          <>
            <circle cx={cx} cy={cy} r={r} fill={color} />
            <path
              d="M4.2 7.3 6 9.1 9.8 5.3"
              stroke="var(--primary-foreground)"
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
        {status === "canceled" && (
          <>
            <circle cx={cx} cy={cy} r={r} fill={color} />
            <path
              d="M4.8 4.8 9.2 9.2 M9.2 4.8 4.8 9.2"
              stroke="var(--primary-foreground)"
              strokeWidth={1.5}
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
    );
  }
);
StatusIcon.displayName = "StatusIcon";

export { STATUS_LABEL };
