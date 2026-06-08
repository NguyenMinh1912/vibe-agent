"use client";

import { ChevronLeft, Cpu, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { AgentList } from "@/components/features/agents/agent-list";
import { AgentTemplateGallery } from "@/components/features/agents/agent-template-gallery";
import { NewAgentDialog } from "@/components/features/agents/new-agent-dialog";
import { Button } from "@/components/ui/button";
import type { AgentTemplate } from "@/lib/agent-catalog";
import type { AgentDTO } from "@/lib/validations/agent-schema";
import type { AiProviderDTO } from "@/lib/validations/ai-provider-schema";

import { DeleteProviderDialog } from "./delete-provider-dialog";
import { ProviderFormDialog } from "./provider-form-dialog";

const tokenFormat = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

type Props = {
  provider: AiProviderDTO;
  agents: AgentDTO[];
  templates: readonly AgentTemplate[];
};

export function ProviderDetailPage({ provider, agents, templates }: Props) {
  const router = useRouter();
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [templateForNew, setTemplateForNew] = useState<
    AgentTemplate | undefined
  >(undefined);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const noModels = provider.models.length === 0;
  const configLine =
    provider.kind === "codex"
      ? (provider.codexHome ?? "Default codex home")
      : (provider.claudeConfigDir ?? "Default config");

  function openNewAgent(template?: AgentTemplate) {
    setTemplateForNew(template);
    setNewAgentOpen(true);
  }

  return (
    <div className="space-y-6">
      <Link
        href="/ai-providers"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        All providers
      </Link>

      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
            <Cpu className="size-4 text-muted-foreground" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">
                {provider.name}
              </h1>
              <span className="shrink-0 rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {provider.kind === "codex" ? "Codex" : "Claude"}
              </span>
            </div>
            {provider.baseUrl ? (
              <p className="break-all font-mono text-xs text-muted-foreground">
                {provider.baseUrl}
              </p>
            ) : null}
            <p className="break-all font-mono text-xs text-muted-foreground/70">
              {configLine}
            </p>
            <div className="flex flex-wrap gap-1.5 pt-2">
              {provider.models.map((m) => (
                <span
                  key={m.id}
                  className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-xs"
                  title={`${m.name} · ${m.contextWindow.toLocaleString()} tokens`}
                >
                  {m.displayName}{" "}
                  <span className="text-muted-foreground">
                    · {tokenFormat.format(m.contextWindow)} ctx
                  </span>
                </span>
              ))}
              {noModels ? (
                <span className="text-xs italic text-muted-foreground">
                  No models — edit to add
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setEditOpen(true)}
          >
            <Pencil className="size-3.5" />
            Edit
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-destructive hover:text-destructive"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="size-3.5" />
            Delete
          </Button>
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">Agents</h2>
            <p className="text-xs text-muted-foreground">
              Agents that run on this provider — each with a model, execution
              mode, and prompt.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => openNewAgent()}
            disabled={noModels}
            title={
              noModels ? "Add a model to this provider first" : undefined
            }
          >
            <Plus className="size-4" />
            New agent
          </Button>
        </div>

        {noModels ? (
          <div className="rounded-md border border-dashed border-border/60 bg-muted/20 p-4 text-sm text-muted-foreground">
            Add at least one model to this provider before creating agents.
          </div>
        ) : null}

        {agents.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
            <p className="text-sm text-muted-foreground">
              No agents on this provider yet.
            </p>
            <Button
              type="button"
              size="sm"
              onClick={() => openNewAgent()}
              disabled={noModels}
            >
              <Plus className="size-4" />
              Create your first agent
            </Button>
          </div>
        ) : (
          <AgentList agents={agents} providers={[provider]} />
        )}
      </section>

      <AgentTemplateGallery
        templates={templates}
        onUseTemplate={(template) => openNewAgent(template)}
        disabled={noModels}
      />

      <NewAgentDialog
        open={newAgentOpen}
        onOpenChange={setNewAgentOpen}
        provider={provider}
        template={templateForNew}
        onCreated={() => router.refresh()}
      />

      {editOpen ? (
        <ProviderFormDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditOpen(false);
          }}
          provider={provider}
        />
      ) : null}

      <DeleteProviderDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        providerId={deleteOpen ? provider.id : null}
        providerName={provider.name}
        onDeleted={() => router.push("/ai-providers")}
      />
    </div>
  );
}
