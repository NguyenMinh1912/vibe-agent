import * as React from "react";
import { CircleDashed } from "lucide-react";

import { getIssueTypeIconComponent } from "@/lib/issue-type-icons";
import { cn } from "@/lib/utils";

export interface IssueTypeIconProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "color"> {
  icon: string | null | undefined;
  color: string | null | undefined;
  name?: string;
  size?: number;
}

// Jira-style issue type badge: a rounded square filled with the type's
// color, holding a small white icon. Falls back to a dashed circle when
// no icon is configured so untyped issues still get a slot in the row.
export const IssueTypeIcon = React.forwardRef<
  HTMLSpanElement,
  IssueTypeIconProps
>(({ icon, color, name, size = 16, className, style, ...props }, ref) => {
  const Icon = getIssueTypeIconComponent(icon);
  const label = name ? `Issue type: ${name}` : "Issue type";

  if (!Icon) {
    return (
      <span
        ref={ref}
        role="img"
        aria-label={label}
        title={name}
        className={cn(
          "inline-flex shrink-0 items-center justify-center text-muted-foreground/70",
          className,
        )}
        style={{ width: size, height: size, ...style }}
        {...props}
      >
        <CircleDashed style={{ width: size, height: size }} strokeWidth={1.5} />
      </span>
    );
  }

  const innerSize = Math.max(8, Math.round(size * 0.72));

  return (
    <span
      ref={ref}
      role="img"
      aria-label={label}
      title={name}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[3px] text-white",
        className,
      )}
      style={{
        width: size,
        height: size,
        backgroundColor: color ?? "#6B7280",
        ...style,
      }}
      {...props}
    >
      <Icon
        style={{ width: innerSize, height: innerSize }}
        strokeWidth={2.5}
        aria-hidden
      />
    </span>
  );
});
IssueTypeIcon.displayName = "IssueTypeIcon";
