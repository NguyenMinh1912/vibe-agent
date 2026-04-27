"use client";

import { Bot, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui";
import type { AgentDTO } from "@/lib/validations/agent-schema";
import type { AiProviderDTO } from "@/lib/validations/ai-provider-schema";
import { cn } from "@/lib/utils";

import { AgentFormDialog } from "./agent-form-dialog";
import { DeleteAgentDialog } from "./delete-agent-dialog";
import { EXECUTION_MODE_LABEL } from "./agent-display";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

type Props = {
  agents: AgentDTO[];
  providers: AiProviderDTO[];
};

export function AgentList({ agents, providers }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState<AgentDTO | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AgentDTO | null>(null);

  const providerById = useMemo(
    () => new Map(providers.map((p) => [p.id, p])),
    [providers],
  );

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {agents.map((agent) => {
          const provider = providerById.get(agent.aiProviderId);
          const modelLabel =
            provider?.models.find((m) => m.name === agent.model)
              ?.displayName ?? agent.model;
          return (
            <Card key={agent.id} className="group relative h-full">
              <CardHeader>
                <div className="flex items-start gap-2">
                  <Bot className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <CardTitle className="truncate text-base">
                    {agent.name}
                  </CardTitle>
                  <div className="ml-auto shrink-0">
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label={`Actions for ${agent.name}`}
                        className={cn(
                          "flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors",
                          "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                        )}
                      >
                        <MoreHorizontal className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(agent)}>
                          <Pencil className="size-3.5" />
                          <span>Edit</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => setPendingDelete(agent)}
                          className="text-destructive focus:text-destructive [&_svg]:text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                          <span>Delete</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                <CardDescription className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                  <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono">
                    {modelLabel}
                  </span>
                  <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5">
                    {EXECUTION_MODE_LABEL[agent.executionMode]}
                  </span>
                  {provider ? (
                    <span className="text-muted-foreground">
                      via {provider.name}
                    </span>
                  ) : (
                    <span className="text-destructive">
                      provider missing
                    </span>
                  )}
                </CardDescription>
                <p className="line-clamp-3 pt-2 text-xs text-muted-foreground">
                  {agent.promptTemplate}
                </p>
                <p className="pt-2 text-xs text-muted-foreground">
                  Created {dateFormat.format(new Date(agent.createdAt))}
                </p>
              </CardHeader>
            </Card>
          );
        })}
      </div>

      {editing ? (
        <AgentFormDialog
          key={editing.id}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          agent={editing}
          providers={providers}
        />
      ) : null}

      <DeleteAgentDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        agentId={pendingDelete?.id ?? null}
        agentName={pendingDelete?.name}
        onDeleted={() => router.refresh()}
      />
    </>
  );
}
