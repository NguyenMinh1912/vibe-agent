import Link from "next/link";
import type { LucideIcon } from "lucide-react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type SidebarNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  // When present, the item renders as a collapsible group whose children are
  // shown nested beneath it (e.g. AI Providers → Claude / Codex, VIBE-382).
  children?: SidebarNavItem[];
};

export function SidebarLink({
  item,
  active,
  collapsed = false,
}: {
  item: SidebarNavItem;
  active: boolean;
  collapsed?: boolean;
}) {
  const Icon = item.icon;

  if (collapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            href={item.href}
            aria-label={item.label}
            className={cn(
              "group flex size-10 items-center justify-center rounded-md transition-colors",
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            <Icon className="size-4" />
          </Link>
        </TooltipTrigger>
        <TooltipContent side="right">{item.label}</TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Link
      href={item.href}
      className={cn(
        "group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
        active
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <Icon
        className={cn(
          "size-4",
          active
            ? "text-accent-foreground"
            : "text-muted-foreground group-hover:text-foreground",
        )}
      />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

export function isSidebarLinkActive(pathname: string, href: string) {
  const path = href.split("?")[0];
  if (path === "/") return pathname === "/";
  return pathname === path || pathname.startsWith(`${path}/`);
}

// Like isSidebarLinkActive, but also requires every query param in `href` to
// match the current URL — so sibling links that differ only by query string
// (e.g. /ai-providers?agent=claude vs ?agent=codex) highlight independently.
export function isSidebarLinkActiveWithQuery(
  pathname: string,
  searchParams: { get(name: string): string | null },
  href: string,
) {
  if (!isSidebarLinkActive(pathname, href)) return false;
  const query = href.split("?")[1];
  if (!query) return true;
  for (const [key, value] of new URLSearchParams(query)) {
    if (searchParams.get(key) !== value) return false;
  }
  return true;
}
