"use client";

import { Plug, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";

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
  createAgentTemplateRequest,
  deleteAgentTemplateRequest,
  listAgentConfigTemplatesRequest,
  updateAgentRequest,
  updateAgentTemplateRequest,
} from "@/lib/api-client";
import {
  CreateAgentSchema,
  CreateAgentTemplateSchema,
  UpdateAgentSchema,
  type AgentConfigTemplateDTO,
  type AgentDTO,
  type AgentExecutionMode,
  type AgentRuntime,
  type CliPermissionMode,
  type AgentTemplateDTO,
  type UpdateAgentInput,
} from "@/lib/validations/agent-schema";
import type { AiProviderDTO } from "@/lib/validations/ai-provider-schema";
import { cn } from "@/lib/utils";

import { AgentMcpDialog } from "./agent-mcp-dialog";
import { AgentTemplateDialog } from "./agent-template-dialog";
import { AgentIconPicker } from "./agent-icon-picker";
import {
  CLI_PERMISSION_MODE_LABEL,
  CLI_PERMISSION_MODE_OPTIONS,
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
  "flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-base md:text-sm shadow-sm transition-colors",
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

type LocalTemplate = {
  /** Stable React key (uuid for existing rows, temp-id for new ones). */
  key: string;
  /** Set when the row exists in the DB. */
  id?: string;
  name: string;
  promptTemplate: string;
  deleted: boolean;
};

function initLocalTemplates(templates: AgentTemplateDTO[]): LocalTemplate[] {
  return templates.map((t) => ({
    key: t.id,
    id: t.id,
    name: t.name,
    promptTemplate: t.promptTemplate,
    deleted: false,
  }));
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
  const [icon, setIcon] = useState<string | null>(agent?.icon ?? null);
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
  const [runtime, setRuntime] = useState<AgentRuntime>(
    agent?.runtime ?? "sdk",
  );
  const [cliPermissionMode, setCliPermissionMode] = useState<CliPermissionMode | null>(
    agent?.cliPermissionMode ?? null,
  );
  const [localTemplates, setLocalTemplates] = useState<LocalTemplate[]>(() =>
    initLocalTemplates(agent?.templates ?? []),
  );
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mcpDialogOpen, setMcpDialogOpen] = useState(false);
  // In create mode the agent doesn't exist yet, so we collect the MCP
  // allowlist into form state and pass it on the create POST. In edit
  // mode the dialog calls the dedicated /agents/:id/mcp endpoints.
  const [pendingMcpTools, setPendingMcpTools] = useState<string[]>([]);
  const [configTemplates, setConfigTemplates] = useState<AgentConfigTemplateDTO[] | null>(null);
  const [promptTemplate, setPromptTemplate] = useState(agent?.promptTemplate ?? "");

  // Load predefined config templates once when opening in create mode.
  useEffect(() => {
    if (!open || isEdit) return;
    let cancelled = false;
    listAgentConfigTemplatesRequest()
      .then((items) => { if (!cancelled) setConfigTemplates(items); })
      .catch(() => { if (!cancelled) setConfigTemplates([]); });
    return () => { cancelled = true; };
  }, [open, isEdit]);

  function applyConfigTemplate(templateId: string) {
    const tpl = configTemplates?.find((t) => t.id === templateId);
    if (!tpl) return;
    setName(tpl.name);
    setPromptTemplate(tpl.promptTemplate);
    // Clamp the template model to one this provider exposes, if a match exists.
    if (selectedProvider?.models.some((m) => m.name === tpl.model)) {
      setModel(tpl.model);
    }
    if (tpl.mcpAllowedTools.length > 0) {
      setPendingMcpTools(tpl.mcpAllowedTools);
    }
  }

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
    if (!next && !isEdit) {
      setConfigTemplates(null);
      setPromptTemplate("");
    }
    onOpenChange(next);
  }

  function updateLocalTemplate(
    key: string,
    field: "name" | "promptTemplate",
    value: string,
  ) {
    setLocalTemplates((prev) =>
      prev.map((t) => (t.key === key ? { ...t, [field]: value } : t)),
    );
  }

  function removeLocalTemplate(key: string) {
    setLocalTemplates((prev) =>
      prev.map((t) => (t.key === key ? { ...t, deleted: true } : t)),
    );
  }

  async function applyTemplateChanges(agentId: string): Promise<void> {
    const originalById = new Map(
      (agent?.templates ?? []).map((t) => [t.id, t]),
    );

    await Promise.all(
      localTemplates.map(async (t) => {
        if (t.deleted) {
          if (t.id) await deleteAgentTemplateRequest(agentId, t.id);
          return;
        }
        const validated = CreateAgentTemplateSchema.safeParse({
          name: t.name,
          promptTemplate: t.promptTemplate,
        });
        if (!validated.success) return; // skip invalid rows silently
        if (!t.id) {
          await createAgentTemplateRequest(agentId, validated.data);
        } else {
          const orig = originalById.get(t.id);
          if (
            orig &&
            (orig.name !== t.name || orig.promptTemplate !== t.promptTemplate)
          ) {
            await updateAgentTemplateRequest(agentId, t.id, {
              ...(orig.name !== t.name ? { name: t.name } : {}),
              ...(orig.promptTemplate !== t.promptTemplate
                ? { promptTemplate: t.promptTemplate }
                : {}),
            });
          }
        }
      }),
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (isEdit && agent) {
        const patch: UpdateAgentInput = {};
        if (name !== agent.name) patch.name = name;
        if (icon !== (agent.icon ?? null)) patch.icon = icon;
        if (aiProviderId !== agent.aiProviderId)
          patch.aiProviderId = aiProviderId;
        if (model !== agent.model) patch.model = model;
        if (executionMode !== agent.executionMode)
          patch.executionMode = executionMode;
        if (runtime !== agent.runtime) patch.runtime = runtime;
        if (cliPermissionMode !== (agent.cliPermissionMode ?? null))
          patch.cliPermissionMode = cliPermissionMode;
        if (promptTemplate !== agent.promptTemplate)
          patch.promptTemplate = promptTemplate;

        if (Object.keys(patch).length > 0) {
          const parsed = UpdateAgentSchema.safeParse(patch);
          if (!parsed.success) {
            setError(parsed.error.issues[0]?.message ?? "Invalid input");
            setSubmitting(false);
            return;
          }
          await updateAgentRequest(agent.id, parsed.data);
        }
        await applyTemplateChanges(agent.id);
      } else {
        const parsed = CreateAgentSchema.safeParse({
          name,
          icon: icon ?? undefined,
          aiProviderId,
          model,
          executionMode,
          runtime,
          cliPermissionMode: cliPermissionMode ?? undefined,
          ...(promptTemplate ? { promptTemplate } : {}),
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
        await applyTemplateChanges(created.id);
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
              ? "Update the agent's name, provider, model, or execution mode."
              : "Define a reusable agent with a provider, model, and execution mode."}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          {!isEdit && configTemplates && configTemplates.length > 0 ? (
            <div className="space-y-2">
              <Label htmlFor="agent-config-template">Start from template</Label>
              <select
                id="agent-config-template"
                className={selectClass}
                defaultValue=""
                onChange={(e) => applyConfigTemplate(e.target.value)}
              >
                <option value="">— none —</option>
                {configTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                Selecting a template pre-fills name, model, and prompt.
              </p>
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="agent-name">Name</Label>
            <div className="flex items-center gap-2">
              <AgentIconPicker value={icon} onChange={setIcon} disabled={submitting} />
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
            <Label htmlFor="agent-runtime">Runtime</Label>
            <select
              id="agent-runtime"
              className={selectClass}
              value={runtime}
              onChange={(e) => setRuntime(e.target.value as AgentRuntime)}
            >
              <option value="sdk">Headless SDK</option>
              <option value="cli">Interactive CLI</option>
            </select>
            <p className="text-xs text-muted-foreground">
              {runtime === "cli"
                ? "Runs the interactive `claude` CLI inside the session terminal."
                : "Runs the headless Claude Agent SDK (default)."}
            </p>
          </div>

          {runtime === "cli" ? (
            <div className="space-y-2">
              <Label htmlFor="agent-cli-permission-mode">Permission mode</Label>
              <select
                id="agent-cli-permission-mode"
                className={selectClass}
                value={cliPermissionMode ?? ""}
                onChange={(e) => {
                  const v = e.target.value;
                  setCliPermissionMode(v ? (v as CliPermissionMode) : null);
                }}
              >
                <option value="">— derive from execution mode —</option>
                {CLI_PERMISSION_MODE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {CLI_PERMISSION_MODE_LABEL[m]}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                Passed as <code>--permission-mode</code> to the Claude CLI. Leave unset
                to derive from the execution mode above.
              </p>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="agent-prompt-template">Prompt template</Label>
            <Textarea
              id="agent-prompt-template"
              placeholder={"You are a helpful coding assistant.\n\nIssue: {{issue_key}} — {{title}}\n\n{{description}}"}
              value={promptTemplate}
              onChange={(e) => setPromptTemplate(e.target.value)}
              maxLength={10_000}
              rows={4}
              className="text-xs"
            />
            <p className="text-xs text-muted-foreground">
              Variables: <code>{"{{title}}"}</code>, <code>{"{{description}}"}</code>,{" "}
              <code>{"{{issue_id}}"}</code>, <code>{"{{issue_key}}"}</code>,{" "}
              <code>{"{{user_message}}"}</code>, <code>{"{{project_id}}"}</code>,{" "}
              <code>{"{{project_name}}"}</code>, <code>{"{{agent_id}}"}</code>,{" "}
              <code>{"{{agent_name}}"}</code>, <code>{"{{agent_model}}"}</code>,{" "}
              <code>{"{{agent_execution_mode}}"}</code>.
            </p>
          </div>

          <NamedTemplatesSection
            templates={localTemplates}
            onAdd={() => setTemplateDialogOpen(true)}
            onUpdate={updateLocalTemplate}
            onRemove={removeLocalTemplate}
          />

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

        <AgentTemplateDialog
          open={templateDialogOpen}
          onOpenChange={setTemplateDialogOpen}
          onSave={(tpl) =>
            setLocalTemplates((prev) => [
              ...prev,
              {
                key: `new-${Date.now()}`,
                name: tpl.name,
                promptTemplate: tpl.promptTemplate,
                deleted: false,
              },
            ])
          }
        />
      </DialogContent>
    </Dialog>
  );
}

function NamedTemplatesSection({
  templates,
  onAdd,
  onUpdate,
  onRemove,
}: {
  templates: LocalTemplate[];
  onAdd: () => void;
  onUpdate: (key: string, field: "name" | "promptTemplate", value: string) => void;
  onRemove: (key: string) => void;
}) {
  const visible = templates.filter((t) => !t.deleted);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>Named templates</Label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onAdd}
          className="h-7 gap-1 text-xs"
        >
          <Plus className="size-3" />
          Add template
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Use <code>@agent-name keyword</code> in comments to trigger a named
        template instead of the default. E.g. <code>@bot build</code> triggers
        the &ldquo;build&rdquo; template.
      </p>
      {visible.length === 0 ? (
        <p className="text-xs text-muted-foreground italic">
          No named templates — add one to enable keyword dispatch.
        </p>
      ) : (
        <div className="space-y-3">
          {visible.map((t) => (
            <div
              key={t.key}
              className="rounded-md border border-border/60 bg-muted/20 p-3 space-y-2"
            >
              <div className="flex items-center gap-2">
                <div className="flex-1 space-y-1">
                  <Label htmlFor={`tmpl-name-${t.key}`} className="text-xs">
                    Keyword
                  </Label>
                  <Input
                    id={`tmpl-name-${t.key}`}
                    placeholder="build"
                    value={t.name}
                    onChange={(e) => onUpdate(t.key, "name", e.target.value)}
                    maxLength={50}
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="mt-5 size-7 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() => onRemove(t.key)}
                  aria-label="Remove template"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
              <div className="space-y-1">
                <Label
                  htmlFor={`tmpl-body-${t.key}`}
                  className="text-xs"
                >
                  Prompt
                </Label>
                <Textarea
                  id={`tmpl-body-${t.key}`}
                  placeholder={"Run the build and report any errors.\n\n{{title}}"}
                  value={t.promptTemplate}
                  onChange={(e) =>
                    onUpdate(t.key, "promptTemplate", e.target.value)
                  }
                  maxLength={10_000}
                  rows={3}
                  className="text-xs"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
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
