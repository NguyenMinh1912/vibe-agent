import {
  ArrowDown,
  ArrowUp,
  AtSign,
  Beaker,
  Bell,
  Bookmark,
  Box,
  Briefcase,
  Bug,
  CheckSquare,
  Circle,
  ClipboardList,
  Cloud,
  Code,
  Compass,
  Database,
  FileText,
  Flag,
  Flame,
  Folder,
  GitBranch,
  Globe,
  HardDrive,
  Heart,
  Hourglass,
  Layers,
  LayoutGrid,
  Lightbulb,
  Lock,
  Map,
  Megaphone,
  MessageCircle,
  Monitor,
  Package,
  Palette,
  Puzzle,
  Rocket,
  Settings,
  Shield,
  Sparkles,
  Square,
  Star,
  Target,
  Tag,
  Terminal,
  Trophy,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

// Whitelist of icons available to issue types. Stored in the database
// by name (kebab-case), rendered by looking up the lucide component.
// Keep this list ordered to control how it appears in the picker grid.
export const ISSUE_TYPE_ICONS = {
  bookmark: Bookmark,
  "check-square": CheckSquare,
  bug: Bug,
  zap: Zap,
  sparkles: Sparkles,
  rocket: Rocket,
  lightbulb: Lightbulb,
  star: Star,
  flag: Flag,
  flame: Flame,
  target: Target,
  trophy: Trophy,
  heart: Heart,
  shield: Shield,
  lock: Lock,
  bell: Bell,
  tag: Tag,
  "arrow-up": ArrowUp,
  "arrow-down": ArrowDown,
  "clipboard-list": ClipboardList,
  "file-text": FileText,
  folder: Folder,
  layers: Layers,
  "layout-grid": LayoutGrid,
  package: Package,
  box: Box,
  puzzle: Puzzle,
  beaker: Beaker,
  wrench: Wrench,
  settings: Settings,
  code: Code,
  terminal: Terminal,
  "git-branch": GitBranch,
  database: Database,
  cloud: Cloud,
  "hard-drive": HardDrive,
  monitor: Monitor,
  globe: Globe,
  compass: Compass,
  map: Map,
  briefcase: Briefcase,
  users: Users,
  megaphone: Megaphone,
  "message-circle": MessageCircle,
  "at-sign": AtSign,
  hourglass: Hourglass,
  palette: Palette,
  circle: Circle,
  square: Square,
} satisfies Record<string, LucideIcon>;

export type IssueTypeIconName = keyof typeof ISSUE_TYPE_ICONS;

export const ISSUE_TYPE_ICON_NAMES = Object.keys(
  ISSUE_TYPE_ICONS,
) as IssueTypeIconName[];

export function isIssueTypeIconName(value: string): value is IssueTypeIconName {
  return value in ISSUE_TYPE_ICONS;
}

export function getIssueTypeIconComponent(
  name: string | null | undefined,
): LucideIcon | null {
  if (!name || !isIssueTypeIconName(name)) return null;
  return ISSUE_TYPE_ICONS[name];
}

// Curated palette shown in the icon picker — matches Jira's vibrant
// type colors. Users can still type a custom hex in the native color
// input.
export const ISSUE_TYPE_COLORS: string[] = [
  "#22C55E",
  "#10B981",
  "#14B8A6",
  "#06B6D4",
  "#0EA5E9",
  "#3B82F6",
  "#6366F1",
  "#8B5CF6",
  "#A855F7",
  "#D946EF",
  "#EC4899",
  "#F43F5E",
  "#EF4444",
  "#F97316",
  "#F59E0B",
  "#EAB308",
  "#84CC16",
  "#6B7280",
];
