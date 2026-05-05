import {
  Coffee,
  Flower2,
  type LucideIcon,
  Monitor,
  Moon,
  Snowflake,
  Sparkles,
  Sun,
  SunMedium,
  TreePine,
  Waves,
} from "lucide-react";

export type ThemeVariant = "light" | "dark" | "system";

export type ThemeDef = {
  id: string;
  label: string;
  icon: LucideIcon;
  variant: ThemeVariant;
  /**
   * Class string applied to <html>. Dark variants include "dark" so
   * Tailwind's dark: utilities keep working.
   */
  className?: string;
  /** Shown in the collapsed dropdown; the rest hide behind "Show more". */
  primary?: boolean;
};

export const THEMES: ThemeDef[] = [
  {
    id: "light",
    label: "Light",
    icon: Sun,
    variant: "light",
    className: "light",
    primary: true,
  },
  {
    id: "dark",
    label: "Dark",
    icon: Moon,
    variant: "dark",
    className: "dark",
    primary: true,
  },
  {
    id: "system",
    label: "System",
    icon: Monitor,
    variant: "system",
    primary: true,
  },
  {
    id: "claude",
    label: "Claude",
    icon: Sparkles,
    variant: "light",
    className: "claude",
    primary: true,
  },
  {
    id: "claude-dark",
    label: "Claude Dark",
    icon: Sparkles,
    variant: "dark",
    className: "claude-dark dark",
  },
  {
    id: "nord",
    label: "Nord",
    icon: Snowflake,
    variant: "dark",
    className: "nord dark",
  },
  {
    id: "solarized",
    label: "Solarized",
    icon: SunMedium,
    variant: "light",
    className: "solarized",
  },
  {
    id: "catppuccin",
    label: "Catppuccin",
    icon: Coffee,
    variant: "dark",
    className: "catppuccin dark",
  },
  {
    id: "rose-pine",
    label: "Rose Pine",
    icon: Flower2,
    variant: "dark",
    className: "rose-pine dark",
  },
  {
    id: "forest",
    label: "Forest",
    icon: TreePine,
    variant: "dark",
    className: "forest dark",
  },
  {
    id: "ocean",
    label: "Ocean",
    icon: Waves,
    variant: "dark",
    className: "ocean dark",
  },
];

export const THEME_IDS = THEMES.map((t) => t.id);

export const THEME_VALUE_MAP: Record<string, string> = Object.fromEntries(
  THEMES.filter((t) => t.className).map((t) => [t.id, t.className!]),
);

export function getThemeDef(id: string | undefined): ThemeDef | undefined {
  return THEMES.find((t) => t.id === id);
}
