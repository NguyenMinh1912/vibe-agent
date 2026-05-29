"use client";

import {
  AlertTriangle,
  GitBranch,
  Plug,
  Settings,
  Tag,
  Terminal,
  Users,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

export type SettingsSection = {
  id: string;
  label: string;
  icon: LucideIcon;
  destructive?: boolean;
};

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: "general", label: "General", icon: Settings },
  { id: "members", label: "Members", icon: Users },
  { id: "sessions", label: "Sessions", icon: Terminal },
  { id: "worktrees", label: "Worktrees", icon: GitBranch },
  { id: "editor", label: "Editor", icon: Zap },
  { id: "issue-types", label: "Issue types", icon: Tag },
  { id: "integrations", label: "Integrations", icon: Plug },
  { id: "danger", label: "Danger zone", icon: AlertTriangle, destructive: true },
];

export function SettingsSidebar() {
  const [activeId, setActiveId] = useState<string>(SETTINGS_SECTIONS[0]!.id);

  useEffect(() => {
    function readHash() {
      const raw = window.location.hash.replace("#", "");
      const found = SETTINGS_SECTIONS.find((s) => s.id === raw);
      setActiveId(found?.id ?? SETTINGS_SECTIONS[0]!.id);
    }
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observed: HTMLElement[] = [];
    for (const section of SETTINGS_SECTIONS) {
      const el = document.getElementById(section.id);
      if (el) observed.push(el);
    }
    if (observed.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort(
            (a, b) =>
              a.boundingClientRect.top - b.boundingClientRect.top,
          );
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      {
        rootMargin: "-20% 0px -60% 0px",
        threshold: 0,
      },
    );
    for (const el of observed) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <nav
      aria-label="Project settings"
      className="flex w-full flex-col gap-0.5"
    >
      {SETTINGS_SECTIONS.map((section) => {
        const Icon = section.icon;
        const active = section.id === activeId;
        return (
          <a
            key={section.id}
            href={`#${section.id}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors",
              "text-muted-foreground hover:bg-accent hover:text-foreground",
              active && "bg-accent font-medium text-foreground",
              section.destructive && active && "text-destructive",
              section.destructive &&
                !active &&
                "hover:text-destructive",
            )}
          >
            <Icon className="size-4" />
            <span className="flex-1 truncate">{section.label}</span>
          </a>
        );
      })}
    </nav>
  );
}
