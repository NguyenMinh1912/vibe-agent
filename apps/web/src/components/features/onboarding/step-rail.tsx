"use client";

import { Check } from "lucide-react";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

type Step = {
  slug: string;
  label: string;
};

const STEPS: Step[] = [
  { slug: "welcome", label: "Welcome" },
  { slug: "profile", label: "Your profile" },
  { slug: "workspace", label: "Workspace" },
  { slug: "project", label: "First project" },
  { slug: "done", label: "All set" },
];

function pathSlug(pathname: string): string {
  const m = pathname.match(/^\/onboarding\/([^\/]+)/);
  return m ? m[1] : "welcome";
}

export function StepRail() {
  const pathname = usePathname() ?? "/onboarding/welcome";
  const currentSlug = pathSlug(pathname);
  const currentIndex = Math.max(
    0,
    STEPS.findIndex((s) => s.slug === currentSlug),
  );

  return (
    <ol className="space-y-3 text-sm">
      {STEPS.map((step, i) => {
        const status =
          i < currentIndex ? "done" : i === currentIndex ? "current" : "todo";
        return (
          <li
            key={step.slug}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2",
              status === "current" && "bg-accent text-accent-foreground",
            )}
          >
            <span
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-medium",
                status === "done" && "border-primary bg-primary text-primary-foreground",
                status === "current" && "border-primary text-primary",
                status === "todo" && "border-border text-muted-foreground",
              )}
            >
              {status === "done" ? (
                <Check className="h-3 w-3" aria-hidden />
              ) : (
                i + 1
              )}
            </span>
            <span
              className={cn(
                status === "todo" && "text-muted-foreground",
                status === "done" && "text-muted-foreground line-through",
              )}
            >
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
