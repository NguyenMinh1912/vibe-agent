"use client";

import { cn } from "@/lib/utils";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { SidebarContent } from "./sidebar-content";
import { useSidebar } from "./sidebar-provider";

export function AppSidebar({ projects }: { projects: ProjectDTO[] }) {
  const { collapsed } = useSidebar();

  return (
    <aside
      data-collapsed={collapsed ? "true" : "false"}
      className={cn(
        "hidden shrink-0 flex-col overflow-hidden border-r border-border/60 bg-muted/20 transition-[width] duration-150 md:flex",
        collapsed ? "md:w-14" : "md:w-60",
      )}
    >
      <SidebarContent projects={projects} collapsed={collapsed} />
    </aside>
  );
}
