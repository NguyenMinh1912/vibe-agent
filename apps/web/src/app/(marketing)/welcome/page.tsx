import type { Metadata } from "next";

import { Welcome } from "@/components/features/marketing/welcome";

export const metadata: Metadata = {
  title: "vibe-agent — ship issues with Claude Code",
  description:
    "A Linear-style issue tracker where every task spins up a live Claude Code session in its own git worktree.",
};

// Isolated welcome route: unlike "/", this path is not subject to the authed
// redirect in middleware, so logged-in users can still view the welcome page.
export default function WelcomePage() {
  return <Welcome />;
}
