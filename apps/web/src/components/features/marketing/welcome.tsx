import Link from "next/link";
import {
  GitBranch,
  GitPullRequest,
  TerminalSquare,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const FEATURES = [
  {
    icon: GitBranch,
    title: "Isolated worktrees",
    description: "Every issue gets its own git worktree and branch — no cross-talk.",
  },
  {
    icon: TerminalSquare,
    title: "Live terminal sessions",
    description: "Watch and drive Claude Code right in the browser, in real time.",
  },
  {
    icon: Users,
    title: "Concurrent agents",
    description: "Run multiple sessions per issue; edits are shared on disk.",
  },
  {
    icon: GitPullRequest,
    title: "Pull requests built in",
    description: "Push your branch and open a PR without leaving the issue.",
  },
] as const;

const STEPS = [
  {
    title: "Create an issue",
    description:
      "Capture the work in a Linear-style issue with status, priority, and context.",
  },
  {
    title: "Spawn a session",
    description:
      "Launch Claude Code in an isolated worktree and collaborate live in the terminal.",
  },
  {
    title: "Review & ship",
    description:
      "Inspect the diff, then push the branch and open a pull request in one click.",
  },
] as const;

export function Welcome() {
  return (
    <div className="flex flex-col">
      {/* Hero */}
      <section className="mx-auto w-full max-w-6xl px-6 py-20 text-center sm:py-28">
        <Badge variant="muted" className="mb-5">
          Issue tracker × Claude Code
        </Badge>
        <h1 className="mx-auto max-w-3xl text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
          Ship issues with Claude Code, live.
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-balance text-base text-muted-foreground">
          vibe-agent is a Linear-style issue tracker where every task spins up a
          Claude Code session in its own git worktree — and you watch it work
          from the browser.
        </p>
        <div className="mt-8 flex items-center justify-center gap-3">
          <Button asChild>
            <Link href="/register">Get started</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/login">Log in</Link>
          </Button>
        </div>
      </section>

      {/* Feature grid */}
      <section className="mx-auto w-full max-w-6xl px-6 pb-20">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, title, description }) => (
            <Card key={title}>
              <CardHeader>
                <Icon className="size-5 text-muted-foreground" aria-hidden />
                <CardTitle className="text-base">{title}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">{description}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="border-t border-border/60 bg-surface/40">
        <div className="mx-auto w-full max-w-6xl px-6 py-20">
          <h2 className="text-center text-2xl font-semibold tracking-tight">
            How it works
          </h2>
          <ol className="mt-10 grid gap-8 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex flex-col gap-2">
                <span className="flex size-8 items-center justify-center rounded-full border border-border text-sm font-medium text-muted-foreground">
                  {i + 1}
                </span>
                <h3 className="text-sm font-semibold tracking-tight">
                  {step.title}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="border-t border-border/60">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-5 px-6 py-20 text-center">
          <h2 className="text-balance text-2xl font-semibold tracking-tight">
            Put Claude Code to work on your backlog.
          </h2>
          <Button asChild>
            <Link href="/register">Get started</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
