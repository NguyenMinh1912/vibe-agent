"use client";

import { Plug } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiClientError,
  createAgentRequest,
  updateAgentRequest,
} from "@/lib/api-client";
import {
  CreateAgentSchema,
  UpdateAgentSchema,
  type AgentDTO,
  type AgentExecutionMode,
  type UpdateAgentInput,
} from "@/lib/validations/agent-schema";
import type { AiProviderDTO } from "@/lib/validations/ai-provider-schema";
import { cn } from "@/lib/utils";

import { AgentMcpDialog } from "./agent-mcp-dialog";
import {
  EXECUTION_MODE_LABEL,
  EXECUTION_MODE_OPTIONS,
} from "./agent-display";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** All providers available for the picker. Required. */
  providers: AiProviderDTO[];
  /** When provided, the dialog edits this agent. Otherwise, it creates a new one. */
  agent?: AgentDTO;
};

const selectClass = cn(
  "flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

const tokenFormat = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

function pickInitialProviderId(
  agent: AgentDTO | undefined,
  providers: AiProviderDTO[],
): string {
  if (agent && providers.some((p) => p.id === agent.aiProviderId)) {
    return agent.aiProviderId;
  }
  return providers[0]?.id ?? "";
}

function pickInitialModel(
  agent: AgentDTO | undefined,
  provider: AiProviderDTO | undefined,
): string {
  if (!provider) return "";
  if (agent && provider.models.some((m) => m.name === agent.model)) {
    return agent.model;
  }
  return provider.models[0]?.name ?? "";
}

export function AgentFormDialog({
  open,
  onOpenChange,
  providers,
  agent,
}: Props) {
  const router = useRouter();
  const isEdit = Boolean(agent);

  const [name, setName] = useState(agent?.name ?? "");
  const [aiProviderId, setAiProviderId] = useState(() =>
    pickInitialProviderId(agent, providers),
  );
  const selectedProvider = useMemo(
    () => providers.find((p) => p.id === aiProviderId),
    [providers, aiProviderId],
  );
  const [model, setModel] = useState(() =>
    pickInitialModel(agent, selectedProvider),
  );
  const [executionMode, setExecutionMode] = useState<AgentExecutionMode>(
    agent?.executionMode ?? "execute",
  );
  const [promptTemplate, setPromptTemplate] = useState(
    agent?.promptTemplate ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mcpDialogOpen, setMcpDialogOpen] = useState(false);
  // In create mode the agent doesn't exist yet, so we collect the MCP
  // allowlist into form state and pass it on the create POST. In edit
  // mode the dialog calls the dedicated /agents/:id/mcp endpoints.
  const [pendingMcpTools, setPendingMcpTools] = useState<string[]>([]);

  // When the provider changes, clamp the model to one this provider exposes.
  // Done in the onChange handler (not an effect) so we set both bits of state
  // in one render pass and avoid cascading updates.
  function handleProviderChange(nextId: string) {
    setAiProviderId(nextId);
    const nextProvider = providers.find((p) => p.id === nextId);
    const nextModels = nextProvider?.models ?? [];
    if (!nextModels.some((m) => m.name === model)) {
      setModel(nextModels[0]?.name ?? "");
    }
  }

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    onOpenChange(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (isEdit && agent) {
        const patch: UpdateAgentInput = {};
        if (name !== agent.name) patch.name = name;
        if (aiProviderId !== agent.aiProviderId)
          patch.aiProviderId = aiProviderId;
        if (model !== agent.model) patch.model = model;
        if (executionMode !== agent.executionMode)
          patch.executionMode = executionMode;
        if (promptTemplate !== agent.promptTemplate)
          patch.promptTemplate = promptTemplate;

        if (Object.keys(patch).length === 0) {
          onOpenChange(false);
          return;
        }
        const parsed = UpdateAgentSchema.safeParse(patch);
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? "Invalid input");
          setSubmitting(false);
          return;
        }
        await updateAgentRequest(agent.id, parsed.data);
      } else {
        const parsed = CreateAgentSchema.safeParse({
          name,
          aiProviderId,
          model,
          executionMode,
          promptTemplate,
          ...(pendingMcpTools.length > 0
            ? { mcpAllowedTools: pendingMcpTools }
            : {}),
        });
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? "Invalid input");
          setSubmitting(false);
          return;
        }
        await createAgentRequest(parsed.data);
      }
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  const noProviders = providers.length === 0;
  const providerHasNoModels =
    Boolean(selectedProvider) && selectedProvider!.models.length === 0;
  const submitDisabled =
    submitting || noProviders || providerHasNoModels || !model;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit agent" : "New agent"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update the agent's name, provider, model, execution mode, or prompt template."
              : "Define a reusable agent with a provider, model, execution mode, and prompt template."}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <Label htmlFor="agent-name">Name</Label>
            <Input
              id="agent-name"
              autoFocus
              placeholder="Code reviewer"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={100}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="agent-provider">AI provider</Label>
            <select
              id="agent-provider"
              className={selectClass}
              value={aiProviderId}
              onChange={(e) => handleProviderChange(e.target.value)}
              disabled={noProviders}
            >
              {noProviders ? (
                <option value="">No providers — create one first</option>
              ) : null}
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {noProviders ? (
              <p className="text-xs text-destructive">
                Create an AI provider before adding agents.
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="agent-model">Model</Label>
              <select
                id="agent-model"
                className={selectClass}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                disabled={!selectedProvider || providerHasNoModels}
              >
                {providerHasNoModels ? (
                  <option value="">No models on this provider</option>
                ) : null}
                {selectedProvider?.models.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.displayName} —{" "}
                    {tokenFormat.format(m.contextWindow)} ctx
                  </option>
                ))}
              </select>
              {providerHasNoModels ? (
                <p className="text-xs text-destructive">
                  Add a model to this provider first.
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="agent-execution-mode">Execution mode</Label>
              <select
                id="agent-execution-mode"
                className={selectClass}
                value={executionMode}
                onChange={(e) =>
                  setExecutionMode(e.target.value as AgentExecutionMode)
                }
              >
                {EXECUTION_MODE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {EXECUTION_MODE_LABEL[m]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="agent-prompt">Prompt template</Label>
            <Textarea
              id="agent-prompt"
              placeholder={
                "You are a senior engineer.\n\n# Task: {{title}}\n\n{{description}}"
              }
              value={promptTemplate}
              onChange={(e) => setPromptTemplate(e.target.value)}
              required
              maxLength={10_000}
              rows={8}
            />
            <p className="text-xs text-muted-foreground">
              Variables: <code>{"{{title}}"}</code>,{" "}
              <code>{"{{description}}"}</code>. If omitted, the issue is
              appended after the template.
            </p>
          </div>

          <McpSection
            agent={agent}
            pendingMcpTools={pendingMcpTools}
            onOpenDialog={() => setMcpDialogOpen(true)}
          />

          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitDisabled}>
              {submitting
                ? isEdit
                  ? "Saving…"
                  : "Creating…"
                : isEdit
                  ? "Save changes"
                  : "Create agent"}
            </Button>
          </DialogFooter>
        </form>

        {mcpDialogOpen ? (
          <AgentMcpDialog
            open
            onOpenChange={setMcpDialogOpen}
            agent={agent}
            initialAllowedTools={pendingMcpTools}
            onSubmit={(tools) => setPendingMcpTools(tools)}
            onChanged={() => router.refresh()}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function McpSection({
  agent,
  pendingMcpTools,
  onOpenDialog,
}: {
  agent: AgentDTO | undefined;
  pendingMcpTools: string[];
  onOpenDialog: () => void;
}) {
  const installed = Boolean(agent?.mcp.enabled);
  const installedCount = agent?.mcp.allowedTools.length ?? 0;
  const summary = agent
    ? installed
      ? `MCP enabled — ${installedCount} tool${installedCount === 1 ? "" : "s"}`
      : "MCP not installed"
    : pendingMcpTools.length > 0
      ? `${pendingMcpTools.length} tool${pendingMcpTools.length === 1 ? "" : "s"} selected — installs on create`
      : "MCP not installed";

  return (
    <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/30 p-2">
      <div className="text-xs">
        <p className="font-medium">Project MCP access</p>
        <p className="text-muted-foreground">{summary}</p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={onOpenDialog}
      >
        <Plug className="size-3.5" />
        {installed || pendingMcpTools.length > 0
          ? "Configure MCP"
          : "Install MCP"}
      </Button>
    </div>
  );
}
