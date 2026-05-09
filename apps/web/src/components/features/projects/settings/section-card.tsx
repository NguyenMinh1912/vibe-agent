import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type Props = {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  className?: string;
  destructive?: boolean;
  children: ReactNode;
};

export function SectionCard({
  id,
  title,
  description,
  className,
  destructive = false,
  children,
}: Props) {
  return (
    <section
      id={id}
      className={cn(
        "scroll-mt-6 rounded-lg border bg-card text-card-foreground shadow-sm",
        destructive && "border-destructive/40",
        className,
      )}
    >
      <header
        className={cn(
          "border-b px-5 py-4",
          destructive && "border-destructive/30",
        )}
      >
        <h2
          className={cn(
            "text-base font-semibold tracking-tight",
            destructive && "text-destructive",
          )}
        >
          {title}
        </h2>
        {description ? (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        ) : null}
      </header>
      <div className="px-5 py-5">{children}</div>
    </section>
  );
}
