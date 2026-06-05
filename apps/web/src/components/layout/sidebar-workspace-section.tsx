"use client";

import Link from "next/link";
import {
  ChevronRight,
  CircleDashed,
  CircleDot,
  Cloud,
  FolderKanban,
  GitPullRequest,
  HardDrive,
  Layers,
  MessageSquare,
  PlayCircle,
  Plus,
  Settings,
} from "lucide-react";
import { useState } from "react";

import { ProjectCirclesNav } from "@/components/features/circles/project-circles-nav";
import { ProjectDocsNav } from "@/components/layout/project-docs-nav";
import { CreateProjectDialog } from "@/components/features/projects/create-project-dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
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
  collapsed = false,
}: {
  projects: ProjectDTO[];
  pathname: string;
  collapsed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const visible = projects.slice(0, VISIBLE_PROJECT_LIMIT);

  return (
    <div className="mb-4">
      {collapsed ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="New project"
              onClick={() => setOpen(true)}
              className="mb-1 flex size-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">New project</TooltipContent>
        </Tooltip>
      ) : (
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
      )}

      <div className={cn("flex flex-col", collapsed ? "gap-1" : "gap-0.5")}>
        <SidebarLink
          item={PROJECTS_INDEX}
          active={pathname === PROJECTS_INDEX.href}
          collapsed={collapsed}
        />
        {visible.map((project) => (
          <ProjectNavItem
            key={project.id}
            project={project}
            pathname={pathname}
            collapsed={collapsed}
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
  collapsed = false,
}: {
  project: ProjectDTO;
  pathname: string;
  collapsed?: boolean;
}) {
  const basePath = `/projects/${project.id}`;
  const isWithin = isSidebarLinkActive(pathname, basePath);
  const [expanded, setExpanded] = useState(isWithin);

  const circlesPath = `${basePath}/circles`;
  const circlesActive = isSidebarLinkActive(pathname, circlesPath);
  const docsBasePath = `/docs/${project.key}`;
  const docsLocalPath = `${docsBasePath}/local`;
  const docsActive = isSidebarLinkActive(pathname, docsBasePath);
  const subItems: SidebarNavItem[] = [
    { href: basePath, label: "Issues", icon: CircleDot },
    {
      href: `${basePath}/pull-requests`,
      label: "Pull requests",
      icon: GitPullRequest,
    },
    { href: `${basePath}/chat`, label: "Chat", icon: MessageSquare },
    { href: circlesPath, label: "Circles", icon: CircleDashed },
    { href: `${basePath}/ci-cd`, label: "CI/CD", icon: PlayCircle },
    { href: docsBasePath, label: "Remote docs", icon: Cloud },
    { href: docsLocalPath, label: "Local docs", icon: HardDrive },
    { href: `${basePath}/settings`, label: "Settings", icon: Settings },
  ];

  if (collapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            href={basePath}
            aria-label={project.name}
            className={cn(
              "group flex size-10 items-center justify-center rounded-md transition-colors",
              isWithin
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            <FolderKanban className="size-4" />
          </Link>
        </TooltipTrigger>
        <TooltipContent
          side="right"
          align="start"
          sideOffset={8}
          className="flex min-w-[180px] flex-col items-stretch gap-0.5 p-1"
        >
          <div className="flex items-center gap-2 px-2 py-1 text-xs font-semibold text-foreground">
            <FolderKanban className="size-3.5 text-muted-foreground" />
            <span className="truncate">{project.name}</span>
          </div>
          <div className="my-0.5 h-px bg-border/60" />
          {subItems.map((item) => {
            const ItemIcon = item.icon;
            const itemActive =
              item.href === basePath
                ? pathname === basePath ||
                  pathname.startsWith(`${basePath}/issues`)
                : isSidebarLinkActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-2 rounded px-2 py-1.5 text-xs transition-colors",
                  itemActive
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <ItemIcon className="size-3.5" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </TooltipContent>
      </Tooltip>
    );
  }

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
          {subItems.map((item) =>
            item.href === circlesPath ? (
              <ProjectCirclesNav
                key={item.href}
                projectId={project.id}
                pathname={pathname}
                active={circlesActive}
              />
            ) : item.href === docsBasePath ? (
              <ProjectDocsNav
                key={item.href}
                projectKey={project.key}
                pathname={pathname}
                active={docsActive}
              />
            ) : item.href === docsLocalPath ? null : (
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
            ),
          )}
        </div>
      )}
    </div>
  );
}
