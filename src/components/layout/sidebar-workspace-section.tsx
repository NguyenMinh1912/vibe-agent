"use client";

import { FolderKanban, Layers, Plus } from "lucide-react";
import { useState } from "react";

import { CreateProjectDialog } from "@/components/features/projects/create-project-dialog";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import {
  isSidebarLinkActive,
  SidebarLink,
  type SidebarNavItem,
} from "./sidebar-link";

const PROJECTS_INDEX: SidebarNavItem = {
  href: "/projects",
  label: "All projects",
  icon: Layers,
};

const VISIBLE_PROJECT_LIMIT = 10;

export function SidebarWorkspaceSection({
  projects,
  pathname,
}: {
  projects: ProjectDTO[];
  pathname: string;
}) {
  const [open, setOpen] = useState(false);
  const visible = projects.slice(0, VISIBLE_PROJECT_LIMIT);

  return (
    <div className="mb-4">
      <div className="mb-1 flex items-center justify-between px-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Workspace
        </span>
        <button
          type="button"
          aria-label="New project"
          onClick={() => setOpen(true)}
          className="flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Plus className="size-3.5" />
        </button>
      </div>
      <div className="flex flex-col gap-0.5">
        <SidebarLink
          item={PROJECTS_INDEX}
          active={pathname === PROJECTS_INDEX.href}
        />
        {visible.map((project) => {
          const item: SidebarNavItem = {
            href: `/projects/${project.id}`,
            label: project.name,
            icon: FolderKanban,
          };
          return (
            <SidebarLink
              key={project.id}
              item={item}
              active={isSidebarLinkActive(pathname, item.href)}
            />
          );
        })}
      </div>
      <CreateProjectDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
