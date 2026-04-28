"use client";

import { usePathname } from "next/navigation";
import { Filter, SlidersHorizontal, Terminal } from "lucide-react";

import { useGlobalTerminal } from "@/components/features/terminal/global-terminal-provider";
import { Button } from "@/components/ui/button";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { MobileNav } from "./mobile-nav";

const titles: Record<string, string> = {
  "/home": "Home",
  "/inbox": "Inbox",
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

export function AppHeader({ projects }: { projects: ProjectDTO[] }) {
  const pathname = usePathname();
  const title = deriveTitle(pathname);
  const { toggle: toggleTerminal, isOpen: terminalOpen } = useGlobalTerminal();

  return (
    <header className="flex h-12 items-center justify-between border-b border-border/60 px-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <MobileNav projects={projects} />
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
          aria-pressed={terminalOpen}
          onClick={() => void toggleTerminal()}
        >
          <Terminal />
        </Button>
      </div>
    </header>
  );
}
