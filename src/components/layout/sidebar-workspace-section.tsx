"use client";

import {
  ChevronRight,
  CircleDot,
  FolderKanban,
  Layers,
  Plus,
  Settings,
} from "lucide-react";
import { useState } from "react";

import { CreateProjectDialog } from "@/components/features/projects/create-project-dialog";
import { cn } from "@/lib/utils";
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
        {visible.map((project) => (
          <ProjectNavItem
            key={project.id}
            project={project}
            pathname={pathname}
          />
        ))}
      </div>
      <CreateProjectDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

function ProjectNavItem({
  project,
  pathname,
}: {
  project: ProjectDTO;
  pathname: string;
}) {
  const basePath = `/projects/${project.id}`;
  const isWithin = isSidebarLinkActive(pathname, basePath);
  const [expanded, setExpanded] = useState(isWithin);

  const subItems: SidebarNavItem[] = [
    { href: basePath, label: "Issues", icon: CircleDot },
    { href: `${basePath}/settings`, label: "Settings", icon: Settings },
  ];

  const isExpanded = expanded || isWithin;

  return (
    <div>
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setExpanded((v) => !v)}
        className={cn(
          "group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
          isWithin
            ? "bg-accent text-accent-foreground"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        )}
      >
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 transition-transform",
            isExpanded && "rotate-90",
          )}
        />
        <FolderKanban
          className={cn(
            "size-4 shrink-0",
            isWithin
              ? "text-accent-foreground"
              : "text-muted-foreground group-hover:text-foreground",
          )}
        />
        <span className="truncate">{project.name}</span>
      </button>
      {isExpanded && (
        <div className="ml-3 mt-0.5 flex flex-col gap-0.5 border-l border-border/60 pl-2">
          {subItems.map((item) => (
            <SidebarLink
              key={item.href}
              item={item}
              active={
                item.href === basePath
                  ? pathname === basePath ||
                    pathname.startsWith(`${basePath}/issues`)
                  : isSidebarLinkActive(pathname, item.href)
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
