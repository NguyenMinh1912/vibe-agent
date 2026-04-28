import type { ProjectDTO } from "@/lib/validations/project-schema";

import { SidebarContent } from "./sidebar-content";

export function AppSidebar({ projects }: { projects: ProjectDTO[] }) {
  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r border-border/60 bg-muted/20 md:flex">
      <SidebarContent projects={projects} />
    </aside>
  );
}
