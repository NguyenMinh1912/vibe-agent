import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Kbd — Linear-style keyboard shortcut hint.
 * Use to annotate actions with their keyboard shortcut (e.g. ⌘K, G then I).
 */
const Kbd = React.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(
  ({ className, children, ...props }, ref) => {
    return (
      <kbd
        ref={ref}
        className={cn(
          "inline-flex min-w-[1.25rem] h-5 items-center justify-center rounded border border-border bg-muted px-1 font-mono text-[10px] font-medium text-muted-foreground leading-none",
          className
        )}
        {...props}
      >
        {children}
      </kbd>
    );
  }
);
Kbd.displayName = "Kbd";

export { Kbd };
