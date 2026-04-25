import { Bot } from "lucide-react";

import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { AgentDTO } from "@/lib/validations/agent-schema";

import { EXECUTION_MODE_LABEL, MODEL_LABEL } from "./agent-display";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function AgentList({ agents }: { agents: AgentDTO[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {agents.map((agent) => (
        <Card key={agent.id} className="h-full">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Bot className="size-4 text-muted-foreground" />
              <CardTitle className="truncate text-base">
                {agent.name}
              </CardTitle>
            </div>
            <CardDescription className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
              <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono">
                {MODEL_LABEL[agent.model]}
              </span>
              <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5">
                {EXECUTION_MODE_LABEL[agent.executionMode]}
              </span>
            </CardDescription>
            <p className="line-clamp-3 pt-2 text-xs text-muted-foreground">
              {agent.promptTemplate}
            </p>
            <p className="pt-2 text-xs text-muted-foreground">
              Created {dateFormat.format(new Date(agent.createdAt))}
            </p>
          </CardHeader>
        </Card>
      ))}
    </div>
  );
}
