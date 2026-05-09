"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronUp, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme } from "@/components/layout/theme-provider";
import { THEMES, getThemeDef } from "@/config/themes";

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [showAll, setShowAll] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const current = getThemeDef(theme);
  const TriggerIcon = mounted && current?.icon ? current.icon : Palette;

  const visible = showAll ? THEMES : THEMES.filter((t) => t.primary);
  const hasMore = THEMES.some((t) => !t.primary);

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (!open) setShowAll(false);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Choose theme">
          <TriggerIcon className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {visible.map((t) => {
          const ItemIcon = t.icon;
          const active = theme === t.id;
          return (
            <DropdownMenuItem
              key={t.id}
              onSelect={() => setTheme(t.id)}
              aria-checked={active}
              className="justify-between"
            >
              <span className="flex items-center gap-2">
                <ItemIcon />
                {t.label}
              </span>
              {active && <Check className="!text-primary" />}
            </DropdownMenuItem>
          );
        })}
        {hasMore && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                setShowAll((prev) => !prev);
              }}
              className="text-muted-foreground"
            >
              {showAll ? <ChevronUp /> : <ChevronDown />}
              {showAll ? "Show less" : "Show more"}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
