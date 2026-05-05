"use client";

import { Files, GitBranch, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type ActivityView = "explorer" | "scm";

type Props = {
  active: ActivityView;
  onSelect: (view: ActivityView) => void;
};

type Item = {
  id: ActivityView;
  label: string;
  icon: LucideIcon;
};

const ITEMS: Item[] = [
  { id: "explorer", label: "Explorer", icon: Files },
  { id: "scm", label: "Source Control", icon: GitBranch },
];

export function EditorActivityBar({ active, onSelect }: Props) {
  return (
    <div className="flex w-12 shrink-0 flex-col items-center border-r border-[#2d2d30] bg-[#333333] py-1">
      {ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = active === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            title={item.label}
            aria-label={item.label}
            aria-pressed={isActive}
            className={cn(
              "relative flex h-12 w-12 items-center justify-center text-[#858585] transition-colors hover:text-white",
              isActive && "text-white",
            )}
          >
            {isActive ? (
              <span
                aria-hidden
                className="absolute left-0 top-0 h-full w-0.5 bg-white"
              />
            ) : null}
            <Icon className="size-6" strokeWidth={1.5} />
          </button>
        );
      })}
    </div>
  );
}
