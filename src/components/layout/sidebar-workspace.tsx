"use client";

import { ChevronsUpDown, Plus, Settings } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function SidebarWorkspace({ collapsed = false }: { collapsed?: boolean }) {
  if (collapsed) {
    return (
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger
              aria-label="Workspace"
              className="flex size-10 items-center justify-center rounded-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex size-6 items-center justify-center rounded bg-primary text-[11px] font-semibold text-primary-foreground">
                V
              </div>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">vibe-agent</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" side="right" className="w-60">
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          <DropdownMenuItem>
            <div className="flex size-5 items-center justify-center rounded bg-primary text-[10px] font-semibold text-primary-foreground">
              V
            </div>
            vibe-agent
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem>
            <Plus />
            New workspace
          </DropdownMenuItem>
          <DropdownMenuItem>
            <Settings />
            Workspace settings
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <div className="flex size-6 items-center justify-center rounded bg-primary text-[11px] font-semibold text-primary-foreground">
          V
        </div>
        <span className="flex-1 truncate text-sm font-medium">vibe-agent</span>
        <ChevronsUpDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
        <DropdownMenuItem>
          <div className="flex size-5 items-center justify-center rounded bg-primary text-[10px] font-semibold text-primary-foreground">
            V
          </div>
          vibe-agent
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem>
          <Plus />
          New workspace
        </DropdownMenuItem>
        <DropdownMenuItem>
          <Settings />
          Workspace settings
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
