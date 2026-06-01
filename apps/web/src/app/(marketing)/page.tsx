import type { Metadata } from "next";

import { Welcome } from "@/components/features/marketing/welcome";

export const metadata: Metadata = {
  title: "vibe-agent — ship issues with Claude Code",
  description:
    "A Linear-style issue tracker where every task spins up a live Claude Code session in its own git worktree.",
};

export default function MarketingHomePage() {
  return <Welcome />;
}
