"use client";

import { Plug } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { AgentTemplate } from "@/lib/agent-catalog";
import { ApiClientError, createAgentRequest } from "@/lib/api-client";
import {
  CreateAgentSchema,
  type AgentExecutionMode,
  type AgentRuntime,
} from "@/lib/validations/agent-schema";
import type { AiProviderDTO } from "@/lib/validations/ai-provider-schema";
import { cn } from "@/lib/utils";

import { AgentMcpDialog } from "./agent-mcp-dialog";
import {
  EXECUTION_MODE_LABEL,
  EXECUTION_MODE_OPTIONS,
} from "./agent-display";

type Props = {
  providers: AiProviderDTO[];
  // When present, the form starts pre-filled from this catalog template
  // (see VIBE-278). The user still picks the provider and can edit
  // everything before creating.
  template?: AgentTemplate;
};

const selectClass = cn(
  "flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-base md:text-sm shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

const tokenFormat = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

function pickInitialProviderId(providers: AiProviderDTO[]): string {
  return providers[0]?.id ?? "";
}

function pickInitialModel(
  provider: AiProviderDTO | undefined,
  modelHint?: string,
): string {
  const models = provider?.models ?? [];
  if (modelHint && models.some((m) => m.name === modelHint)) {
    return modelHint;
  }
  return models[0]?.name ?? "";
}

export function AgentCreatePage({ providers, template }: Props) {
  const router = useRouter();

  const [name, setName] = useState(template?.name ?? "");
  // Pre-filled from the catalog blurb so template-created agents arrive
  // with a routing hint an orchestrator can read.
  const [description, setDescription] = useState(template?.description ?? "");
  const [aiProviderId, setAiProviderId] = useState(() =>
    pickInitialProviderId(providers),
  );
  const selectedProvider = useMemo(
    () => providers.find((p) => p.id === aiProviderId),
    [providers, aiProviderId],
  );
  const [model, setModel] = useState(() =>
    pickInitialModel(selectedProvider, template?.modelHint),
  );
  const [executionMode, setExecutionMode] = useState<AgentExecutionMode>(
    template?.executionMode ?? "execute",
  );
  const [runtime, setRuntime] = useState<AgentRuntime>(
    template?.runtime ?? "sdk",
  );
  const [promptTemplate, setPromptTemplate] = useState(
    template?.promptTemplate ?? "",
  );
  const [systemPromptTemplate, setSystemPromptTemplate] = useState(
    template?.systemPromptTemplate ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mcpDialogOpen, setMcpDialogOpen] = useState(false);
  const [pendingMcpTools, setPendingMcpTools] = useState<string[]>(
    template?.mcpAllowedTools ?? [],
  );

  function handleProviderChange(nextId: string) {
    setAiProviderId(nextId);
    const nextProvider = providers.find((p) => p.id === nextId);
    const nextModels = nextProvider?.models ?? [];
    if (!nextModels.some((m) => m.name === model)) {
      setModel(nextModels[0]?.name ?? "");
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const parsed = CreateAgentSchema.safeParse({
        name,
        ...(description.trim() ? { description: description.trim() } : {}),
        aiProviderId,
        model,
        executionMode,
        runtime,
        // Carried from the template; the form has no icon input today.
        ...(template?.icon ? { icon: template.icon } : {}),
        // Only meaningful for cli runtime; the server ignores it for sdk.
        ...(runtime === "cli" && template?.cliPermissionMode
          ? { cliPermissionMode: template.cliPermissionMode }
          : {}),
        ...(promptTemplate ? { promptTemplate } : {}),
        ...(systemPromptTemplate
          ? { systemPromptTemplate }
          : {}),
        ...(pendingMcpTools.length > 0
          ? { mcpAllowedTools: pendingMcpTools }
          : {}),
      });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "Invalid input");
        setSubmitting(false);
        return;
      }
      const created = await createAgentRequest(parsed.data);
      router.push(`/agents/${created.id}`);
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
    <form className="space-y-6" onSubmit={handleSubmit} noValidate>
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
        <Label htmlFor="agent-description">Description</Label>
        <Textarea
          id="agent-description"
          placeholder="Reviews changes for correctness and clarity — reports findings without editing code."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
          rows={2}
          className="text-xs"
        />
        <p className="text-xs text-muted-foreground">
          A short blurb of what this agent is for. Shown to an orchestrator so
          it can route work to the right specialist.
        </p>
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
                {m.displayName} — {tokenFormat.format(m.contextWindow)} ctx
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
        <Label htmlFor="agent-runtime">Runtime</Label>
        <select
          id="agent-runtime"
          className={selectClass}
          value={runtime}
          onChange={(e) => setRuntime(e.target.value as AgentRuntime)}
        >
          <option value="sdk">Headless SDK</option>
          <option value="cli">Claude CLI</option>
          <option value="codex">Codex CLI</option>
        </select>
        <p className="text-xs text-muted-foreground">
          {runtime === "cli"
            ? "Runs the interactive `claude` CLI inside the session terminal."
            : runtime === "codex"
              ? "Runs the interactive OpenAI `codex` CLI inside the session terminal."
              : "Runs the headless Claude Agent SDK (default)."}
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="agent-prompt-template">Prompt template</Label>
        <Textarea
          id="agent-prompt-template"
          placeholder={
            "You are a helpful coding assistant.\n\nIssue: {{issue_key}} — {{title}}\n\n{{description}}"
          }
          value={promptTemplate}
          onChange={(e) => setPromptTemplate(e.target.value)}
          maxLength={10_000}
          rows={5}
          className="text-xs"
        />
        <p className="text-xs text-muted-foreground">
          Variables: <code>{"{{title}}"}</code>,{" "}
          <code>{"{{description}}"}</code>, <code>{"{{issue_id}}"}</code>,{" "}
          <code>{"{{issue_key}}"}</code>, <code>{"{{user_message}}"}</code>,{" "}
          <code>{"{{project_id}}"}</code>, <code>{"{{project_name}}"}</code>,{" "}
          <code>{"{{agent_id}}"}</code>, <code>{"{{agent_name}}"}</code>,{" "}
          <code>{"{{agent_model}}"}</code>,{" "}
          <code>{"{{agent_execution_mode}}"}</code>.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="agent-system-prompt-template">System prompt</Label>
        <Textarea
          id="agent-system-prompt-template"
          placeholder={
            "Always reply in concise bullet points.\nProject: {{project_name}}."
          }
          value={systemPromptTemplate}
          onChange={(e) => setSystemPromptTemplate(e.target.value)}
          maxLength={10_000}
          rows={4}
          className="text-xs"
        />
        <p className="text-xs text-muted-foreground">
          Appended to Claude Code&rsquo;s default system prompt via{" "}
          <code>--append-system-prompt</code>. Supports the same{" "}
          <code>{"{{variable}}"}</code> placeholders as the prompt template.
        </p>
      </div>

      <McpSection
        pendingMcpTools={pendingMcpTools}
        onOpenDialog={() => setMcpDialogOpen(true)}
      />

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push("/agents")}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={submitDisabled}>
          {submitting ? "Creating…" : "Create agent"}
        </Button>
      </div>

      {mcpDialogOpen ? (
        <AgentMcpDialog
          open
          onOpenChange={setMcpDialogOpen}
          agent={undefined}
          initialAllowedTools={pendingMcpTools}
          onSubmit={(tools) => setPendingMcpTools(tools)}
          onChanged={() => {}}
        />
      ) : null}
    </form>
  );
}

function McpSection({
  pendingMcpTools,
  onOpenDialog,
}: {
  pendingMcpTools: string[];
  onOpenDialog: () => void;
}) {
  const summary =
    pendingMcpTools.length > 0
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
        {pendingMcpTools.length > 0 ? "Configure MCP" : "Install MCP"}
      </Button>
    </div>
  );
}
