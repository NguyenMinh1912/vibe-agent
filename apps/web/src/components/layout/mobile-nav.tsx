"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import type { HostDTO } from "@/lib/validations/host-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { SidebarContent } from "./sidebar-content";

export function MobileNav({
  projects,
  hosts,
  activeHostId,
}: {
  projects: ProjectDTO[];
  hosts: HostDTO[];
  activeHostId: string | null;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [trackedPath, setTrackedPath] = useState(pathname);
  if (pathname !== trackedPath) {
    setTrackedPath(pathname);
    if (open) setOpen(false);
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Open navigation menu"
          className="md:hidden"
        >
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        className="flex w-72 flex-col bg-muted/20 p-0"
      >
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <SidebarContent
          projects={projects}
          hosts={hosts}
          activeHostId={activeHostId}
        />
      </SheetContent>
    </Sheet>
  );
}
