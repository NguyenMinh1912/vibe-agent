"use client";

import { usePathname } from "next/navigation";
import {
  Bot,
  CircleDot,
  Cpu,
  Home,
  Plug,
  Search,
  Server,
  Star,
  Terminal,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useAuth } from "@/components/features/auth";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { HostDTO } from "@/lib/validations/host-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import {
  isSidebarLinkActive,
  SidebarLink,
  type SidebarNavItem,
} from "./sidebar-link";
import { SidebarHostSelector } from "./sidebar-host-selector";
import { SidebarUser } from "./sidebar-user";
import { SidebarWorkspace } from "./sidebar-workspace";
import { SidebarWorkspaceSection } from "./sidebar-workspace-section";

const primaryNav: SidebarNavItem[] = [
  { href: "/home", label: "Home", icon: Home },
  { href: "/issues", label: "My Issues", icon: CircleDot },
  { href: "/sessions", label: "Sessions", icon: Terminal },
  { href: "/agents", label: "Agents", icon: Bot },
  { href: "/ai-providers", label: "AI Providers", icon: Cpu },
  { href: "/mcp-servers", label: "MCP Servers", icon: Plug },
];

// The Hosts page only matters in paired-host mode. In in-process mode
// (the install.sh default, VIBE_IN_PROCESS_HOST) there's nothing to
// pair, so hide it to avoid distracting the user (VIBE-360).
const hostsNavItem: SidebarNavItem = {
  href: "/hosts",
  label: "Hosts",
  icon: Server,
};

const favorites: SidebarNavItem[] = [
  { href: "/issues?fav=triage", label: "Triage", icon: Star },
];

export function SidebarContent({
  projects,
  hosts,
  activeHostId,
  collapsed = false,
}: {
  projects: ProjectDTO[];
  hosts: HostDTO[];
  activeHostId: string | null;
  collapsed?: boolean;
}) {
  const pathname = usePathname();
  const { inProcessHostMode } = useAuth();

  const navItems = inProcessHostMode
    ? primaryNav
    : [...primaryNav, hostsNavItem];

  return (
    <>
      <div className={cn("pt-3", collapsed ? "px-2" : "px-3")}>
        <SidebarWorkspace collapsed={collapsed} />
      </div>

      {!inProcessHostMode && (
        <div className={cn("pt-2", collapsed ? "px-2" : "px-3")}>
          <SidebarHostSelector
            hosts={hosts}
            activeHostId={activeHostId}
            collapsed={collapsed}
          />
        </div>
      )}

      <div className={cn("pt-3", collapsed ? "px-2" : "px-3")}>
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="Search"
                className="flex size-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Search className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              Search<Kbd className="ml-1 border-border/60">⌘K</Kbd>
            </TooltipContent>
          </Tooltip>
        ) : (
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-md border border-border/60 bg-background/60 px-2 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Search className="size-3.5" />
            <span className="flex-1">Search…</span>
            <Kbd>⌘K</Kbd>
          </button>
        )}
      </div>

      <nav
        className={cn(
          "flex-1 overflow-y-auto py-3",
          collapsed ? "px-2" : "px-2",
        )}
      >
        <SidebarSection
          items={navItems}
          pathname={pathname}
          collapsed={collapsed}
        />
        <SidebarWorkspaceSection
          projects={projects}
          pathname={pathname}
          collapsed={collapsed}
        />
        <SidebarSection
          label="Favorites"
          items={favorites}
          pathname={pathname}
          collapsed={collapsed}
        />
      </nav>

      <div
        className={cn(
          "border-t border-border/60",
          collapsed ? "p-2" : "p-2",
        )}
      >
        <SidebarUser collapsed={collapsed} />
      </div>
    </>
  );
}

function SidebarSection({
  label,
  action,
  items,
  pathname,
  collapsed = false,
}: {
  label?: string;
  action?: { label: string; icon: LucideIcon };
  items: SidebarNavItem[];
  pathname: string;
  collapsed?: boolean;
}) {
  return (
    <div className="mb-4">
      {label && !collapsed && (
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
      <div className={cn("flex flex-col", collapsed ? "gap-1" : "gap-0.5")}>
        {items.map((item) => (
          <SidebarLink
            key={item.href}
            item={item}
            active={isSidebarLinkActive(pathname, item.href)}
            collapsed={collapsed}
          />
        ))}
      </div>
    </div>
  );
}
