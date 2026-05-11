"use client";

import { usePathname } from "next/navigation";
import {
  Filter,
  PanelLeft,
  PanelLeftOpen,
  SlidersHorizontal,
  Terminal,
} from "lucide-react";

import { NotificationBell } from "@/components/features/notifications/notification-bell";
import { useGlobalTerminal } from "@/components/features/terminal/global-terminal-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { HostDTO } from "@/lib/validations/host-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { MobileNav } from "./mobile-nav";
import { useSidebar } from "./sidebar-provider";
import { ThemeToggle } from "./theme-toggle";

const titles: Record<string, string> = {
  "/home": "Home",
  "/issues": "Issues",
  "/projects": "Projects",
};

function deriveTitle(pathname: string) {
  if (titles[pathname]) return titles[pathname];
  const segment = pathname.split("/").filter(Boolean)[0];
  if (!segment) return "Workspace";
  const base = `/${segment}`;
  return titles[base] ?? segment.charAt(0).toUpperCase() + segment.slice(1);
}

export function AppHeader({
  projects,
  hosts,
  activeHostId,
}: {
  projects: ProjectDTO[];
  hosts: HostDTO[];
  activeHostId: string | null;
}) {
  const pathname = usePathname();
  const title = deriveTitle(pathname);
  const { toggle: toggleTerminal, isOpen: terminalOpen } = useGlobalTerminal();
  const { collapsed: sidebarCollapsed, toggle: toggleSidebar } = useSidebar();

  const isDocsPage = pathname.startsWith("/docs/");

  return (
    <header
      className={cn(
        "flex h-12 items-center justify-between border-b border-border/60 px-4",
        isDocsPage && "hidden md:flex",
      )}
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <MobileNav
          projects={projects}
          hosts={hosts}
          activeHostId={activeHostId}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-pressed={!sidebarCollapsed}
          onClick={toggleSidebar}
          className="hidden md:inline-flex"
        >
          {sidebarCollapsed ? <PanelLeftOpen /> : <PanelLeft />}
        </Button>
        {title}
      </div>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" aria-label="Filter">
          <Filter />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Display options">
          <SlidersHorizontal />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Toggle terminal"
          aria-keyshortcuts="Alt+T"
          aria-pressed={terminalOpen}
          title="Toggle terminal (Alt+T)"
          onClick={() => void toggleTerminal()}
        >
          <Terminal />
        </Button>
        <NotificationBell />
        <ThemeToggle />
      </div>
    </header>
  );
}
