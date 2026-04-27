"use client";

import { usePathname } from "next/navigation";
import {
  Bot,
  CircleDot,
  Cpu,
  Home,
  Inbox,
  Search,
  Star,
  Terminal,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Kbd } from "@/components/ui/kbd";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import {
  isSidebarLinkActive,
  SidebarLink,
  type SidebarNavItem,
} from "./sidebar-link";
import { SidebarUser } from "./sidebar-user";
import { SidebarWorkspace } from "./sidebar-workspace";
import { SidebarWorkspaceSection } from "./sidebar-workspace-section";

const primaryNav: SidebarNavItem[] = [
  { href: "/home", label: "Home", icon: Home },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/issues", label: "My Issues", icon: CircleDot },
  { href: "/sessions", label: "Sessions", icon: Terminal },
  { href: "/agents", label: "Agents", icon: Bot },
  { href: "/ai-providers", label: "AI Providers", icon: Cpu },
];

const favorites: SidebarNavItem[] = [
  { href: "/issues?fav=triage", label: "Triage", icon: Star },
];

export function AppSidebar({ projects }: { projects: ProjectDTO[] }) {
  const pathname = usePathname();

  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r border-border/60 bg-muted/20 md:flex">
      <div className="px-3 pt-3">
        <SidebarWorkspace />
      </div>

      <div className="px-3 pt-3">
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-md border border-border/60 bg-background/60 px-2 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Search className="size-3.5" />
          <span className="flex-1">Search…</span>
          <Kbd>⌘K</Kbd>
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-3">
        <SidebarSection items={primaryNav} pathname={pathname} />

        <SidebarWorkspaceSection projects={projects} pathname={pathname} />

        <SidebarSection
          label="Favorites"
          items={favorites}
          pathname={pathname}
        />
      </nav>

      <div className="border-t border-border/60 p-2">
        <SidebarUser />
      </div>
    </aside>
  );
}

function SidebarSection({
  label,
  action,
  items,
  pathname,
}: {
  label?: string;
  action?: { label: string; icon: LucideIcon };
  items: SidebarNavItem[];
  pathname: string;
}) {
  return (
    <div className="mb-4">
      {label && (
        <div className="mb-1 flex items-center justify-between px-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {label}
          </span>
          {action && (
            <button
              type="button"
              aria-label={action.label}
              className="flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <action.icon className="size-3.5" />
            </button>
          )}
        </div>
      )}
      <div className="flex flex-col gap-0.5">
        {items.map((item) => (
          <SidebarLink
            key={item.href}
            item={item}
            active={isSidebarLinkActive(pathname, item.href)}
          />
        ))}
      </div>
    </div>
  );
}
