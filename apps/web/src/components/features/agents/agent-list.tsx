"use client";

import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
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
import { formatDate } from "@/lib/date-format";
import type { AgentDTO } from "@/lib/validations/agent-schema";
import type { AiProviderDTO } from "@/lib/validations/ai-provider-schema";
import { cn } from "@/lib/utils";

import { DeleteAgentDialog } from "./delete-agent-dialog";
import { AgentIconDisplay } from "./agent-icon-picker";
import { EXECUTION_MODE_LABEL } from "./agent-display";

type Props = {
  agents: AgentDTO[];
  providers: AiProviderDTO[];
};

export function AgentList({ agents, providers }: Props) {
  const router = useRouter();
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
              <button
                type="button"
                onClick={() =>
                  router.push(
                    `/ai-providers/${agent.aiProviderId}/agents/${agent.id}`,
                  )
                }
                aria-label={`Open ${agent.name} details`}
                className="absolute inset-0 z-0 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <CardHeader className="relative z-10 pointer-events-none">
                <div className="flex items-start gap-2">
                  <AgentIconDisplay icon={agent.icon} className="mt-0.5 size-4 shrink-0" />
                  <CardTitle className="truncate text-base">
                    {agent.name}
                  </CardTitle>
                  <div className="ml-auto shrink-0 pointer-events-auto">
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
                        <DropdownMenuItem
                          onSelect={() =>
                            router.push(
                              `/ai-providers/${agent.aiProviderId}/agents/${agent.id}`,
                            )
                          }
                        >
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
                    <span className="text-destructive">provider missing</span>
                  )}
                </CardDescription>
                <p className="line-clamp-3 pt-2 text-xs text-muted-foreground">
                  {agent.description || agent.promptTemplate}
                </p>
                <p className="pt-2 text-xs text-muted-foreground">
                  Created {formatDate(agent.createdAt)}
                </p>
              </CardHeader>
            </Card>
          );
        })}
      </div>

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
