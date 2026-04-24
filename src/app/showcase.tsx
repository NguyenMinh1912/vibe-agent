"use client";

import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Kbd,
  Label,
  PriorityIcon,
  Separator,
  StatusIcon,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui";

export default function Showcase() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex h-12 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2">
          <div className="size-5 rounded bg-primary" />
          <span className="text-sm font-semibold tracking-tight">
            vibe-agent
          </span>
          <Badge variant="muted" className="ml-2">
            base components
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="sm">
                <span>Search</span>
                <Kbd className="ml-1">⌘K</Kbd>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Open command palette</TooltipContent>
          </Tooltip>
          <Avatar>
            <AvatarFallback>MN</AvatarFallback>
          </Avatar>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-10">
        <section className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight">
            UI component kit
          </h1>
          <p className="text-sm text-muted-foreground">
            Linear-inspired primitives for vibe-agent. See{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">
              DESIGN.md
            </code>{" "}
            for the full design system.
          </p>
        </section>

        <Card>
          <CardHeader>
            <CardTitle>Buttons</CardTitle>
            <CardDescription>
              Primary, secondary, and icon variants.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <Button>New issue</Button>
            <Button variant="secondary">Filter</Button>
            <Button variant="outline">Cancel</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Delete</Button>
            <Button size="sm">Small</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Form fields</CardTitle>
            <CardDescription>Inputs, labels, and textareas.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title">Title</Label>
              <Input id="title" placeholder="Fix login redirect" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="desc">Description</Label>
              <Textarea id="desc" placeholder="Add more context..." />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Status & priority</CardTitle>
            <CardDescription>
              Linear-style indicators for issue state.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-4">
              {(
                [
                  "backlog",
                  "todo",
                  "in_progress",
                  "in_review",
                  "done",
                  "canceled",
                ] as const
              ).map((s) => (
                <div key={s} className="flex items-center gap-2 text-sm">
                  <StatusIcon status={s} />
                  <span className="capitalize">{s.replace("_", " ")}</span>
                </div>
              ))}
            </div>
            <Separator />
            <div className="flex flex-wrap items-center gap-4">
              {(
                ["none", "low", "medium", "high", "urgent"] as const
              ).map((p) => (
                <div key={p} className="flex items-center gap-2 text-sm">
                  <PriorityIcon priority={p} />
                  <span className="capitalize">{p}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Badges & shortcuts</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <Badge>default</Badge>
            <Badge variant="secondary">secondary</Badge>
            <Badge variant="outline">outline</Badge>
            <Badge variant="muted">muted</Badge>
            <Badge variant="success">success</Badge>
            <Badge variant="warning">warning</Badge>
            <Badge variant="destructive">destructive</Badge>
            <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd> to open palette
            </span>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
