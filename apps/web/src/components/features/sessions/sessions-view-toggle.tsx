"use client";

import { LayoutList, Settings, SquareTerminal } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import type { SessionsViewMode } from "./use-sessions-view-mode";

type Props = {
  value: SessionsViewMode;
  onChange: (next: SessionsViewMode) => void;
};

/**
 * Session view-mode selector: a compact List/Terminal segmented toggle plus a
 * settings gear that sets the same value as the global default (the toggle and
 * the gear write one shared preference, so switching here is "set default").
 */
export function SessionsViewToggle({ value, onChange }: Props) {
  return (
    <div className="flex items-center gap-1">
      <div
        role="radiogroup"
        aria-label="Session view mode"
        className="inline-flex h-7 items-center rounded-md bg-muted/40 p-0.5"
      >
        <ToggleButton
          active={value === "list"}
          onClick={() => onChange("list")}
          label="List view"
          icon={<LayoutList className="size-3.5" />}
        />
        <ToggleButton
          active={value === "terminal"}
          onClick={() => onChange("terminal")}
          label="Terminal view"
          icon={<SquareTerminal className="size-3.5" />}
        />
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Session view settings"
            title="Session view settings"
          >
            <Settings className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Default session view</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(next) => onChange(next as SessionsViewMode)}
          >
            <DropdownMenuRadioItem value="list">List</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="terminal">
              Terminal
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function ToggleButton({
  active,
  onClick,
  label,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "inline-flex size-6 items-center justify-center rounded-sm transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-background text-foreground shadow-sm"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
    </button>
  );
}
