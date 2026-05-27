"use client";

import {
  Check,
  Copy,
  CopyPlus,
  Pencil,
  Plug,
  Plus,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiClientError,
  createAgentTemplateRequest,
  deleteAgentTemplateRequest,
  getAgentMcpConfigRequest,
  updateAgentRequest,
  updateAgentTemplateRequest,
} from "@/lib/api-client";
import { formatDateTime } from "@/lib/date-format";
import {
  CreateAgentTemplateSchema,
  UpdateAgentSchema,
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
import { CloneAgentDialog } from "./clone-agent-dialog";
import { DeleteAgentDialog } from "./delete-agent-dialog";
import { AgentIconPicker, AgentIconDisplay } from "./agent-icon-picker";
import {
  CLI_PERMISSION_MODE_LABEL,
  CLI_PERMISSION_MODE_OPTIONS,
  EXECUTION_MODE_LABEL,
  EXECUTION_MODE_OPTIONS,
} from "./agent-display";

type Props = {
  agent: AgentDTO;
  providers: AiProviderDTO[];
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

type LocalTemplate = {
  key: string;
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

export function AgentDetailPage({ agent, providers }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-xl">
            <AgentIconDisplay icon={agent.icon} />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight">
              {agent.name}
            </h1>
            <p className="text-sm text-muted-foreground">
              {formatDateTime(agent.updatedAt) !==
              formatDateTime(agent.createdAt)
                ? `Updated ${formatDateTime(agent.updatedAt)}`
                : `Created ${formatDateTime(agent.createdAt)}`}
            </p>
          </div>
        </div>

        {!editing ? (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditing(true)}
            >
              <Pencil className="size-3.5" />
              Edit
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCloneOpen(true)}
            >
              <CopyPlus className="size-3.5" />
              Clone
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
        ) : null}
      </div>

      {editing ? (
        <AgentEditForm
          agent={agent}
          providers={providers}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            router.refresh();
          }}
        />
      ) : (
        <AgentView agent={agent} providers={providers} />
      )}

      <DeleteAgentDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        agentId={agent.id}
        agentName={agent.name}
        onDeleted={() => router.push("/agents")}
      />

      {cloneOpen ? (
        <CloneAgentDialog
          open
          onOpenChange={setCloneOpen}
          agent={agent}
          onCloned={(clone) => router.push(`/agents/${clone.id}`)}
        />
      ) : null}
    </div>
  );
}

function AgentView({
  agent,
  providers,
}: {
  agent: AgentDTO;
  providers: AiProviderDTO[];
}) {
  const provider = providers.find((p) => p.id === agent.aiProviderId) ?? null;
  const modelLabel =
    provider?.models.find((m) => m.name === agent.model)?.displayName ??
    agent.model;

  const mcpConfig = useMemo(() => renderMcpConfigPreview(agent), [agent]);

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-[8rem_1fr] items-center gap-y-3 text-sm">
        <dt className="text-muted-foreground">Provider</dt>
        <dd>
          {provider ? (
            <span>{provider.name}</span>
          ) : (
            <span className="text-destructive">Provider missing</span>
          )}
        </dd>
        <dt className="text-muted-foreground">Model</dt>
        <dd className="font-mono text-xs">{modelLabel}</dd>
        <dt className="text-muted-foreground">Mode</dt>
        <dd>{EXECUTION_MODE_LABEL[agent.executionMode]}</dd>
        <dt className="text-muted-foreground">Runtime</dt>
        <dd>{agent.runtime === "cli" ? "Interactive CLI" : "Headless SDK"}</dd>
        {agent.runtime === "cli" && agent.cliPermissionMode ? (
          <>
            <dt className="text-muted-foreground">Permission mode</dt>
            <dd>{CLI_PERMISSION_MODE_LABEL[agent.cliPermissionMode]}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">MCP</dt>
        <dd>
          {agent.mcp.enabled ? (
            <span className="inline-flex items-center gap-1.5 text-xs">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              <span>Installed</span>
              {agent.mcp.apiKeyPrefix ? (
                <code className="ml-1 font-mono text-muted-foreground">
                  {agent.mcp.apiKeyPrefix}…
                </code>
              ) : null}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Not installed</span>
          )}
        </dd>
        <dt className="text-muted-foreground">Created</dt>
        <dd className="text-xs text-muted-foreground">
          {formatDateTime(agent.createdAt)}
        </dd>
      </dl>

      {agent.promptTemplate ? (
        <section className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Prompt template
          </p>
          <pre className="whitespace-pre-wrap rounded-md border border-border/60 bg-muted/30 p-3 font-sans text-xs leading-relaxed text-foreground">
            {agent.promptTemplate}
          </pre>
        </section>
      ) : null}

      {agent.systemPromptTemplate ? (
        <section className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            System prompt
          </p>
          <pre className="whitespace-pre-wrap rounded-md border border-border/60 bg-muted/30 p-3 font-sans text-xs leading-relaxed text-foreground">
            {agent.systemPromptTemplate}
          </pre>
        </section>
      ) : null}

      {agent.templates.length > 0 ? (
        <section className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Named templates
          </p>
          <ul className="space-y-2">
            {agent.templates.map((tpl) => (
              <li
                key={tpl.id}
                className="rounded-md border border-border/60 bg-muted/30 p-3"
              >
                <p className="mb-1 font-mono text-xs font-medium">{tpl.name}</p>
                <pre className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                  {tpl.promptTemplate}
                </pre>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            mcp.json
          </p>
          <CopyButton agent={agent} fallback={mcpConfig} />
        </div>
        {agent.mcp.enabled ? (
          <p className="text-xs text-muted-foreground">
            Rendered into the spawned <code>claude</code> CLI at session launch.
            The bearer token is shown as its prefix only —{" "}
            <code className="font-mono">{agent.mcp.apiKeyPrefix}…</code> — the
            full token never leaves the server.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            MCP is not installed for this agent. Install MCP to populate this
            file.
          </p>
        )}
        {agent.mcp.allowedTools.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {agent.mcp.allowedTools.map((tool) => (
              <span
                key={tool}
                className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono text-[11px]"
              >
                {tool}
              </span>
            ))}
          </div>
        ) : null}
        <pre className="overflow-x-auto rounded-md border border-border/60 bg-muted/30 p-3 font-mono text-xs leading-relaxed">
          {mcpConfig}
        </pre>
      </section>
    </div>
  );
}

function AgentEditForm({
  agent,
  providers,
  onCancel,
  onSaved,
}: {
  agent: AgentDTO;
  providers: AiProviderDTO[];
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(agent.name);
  const [icon, setIcon] = useState<string | null>(agent.icon ?? null);
  const [aiProviderId, setAiProviderId] = useState(agent.aiProviderId);
  const selectedProvider = useMemo(
    () => providers.find((p) => p.id === aiProviderId),
    [providers, aiProviderId],
  );
  const [model, setModel] = useState(agent.model);
  const [executionMode, setExecutionMode] = useState<AgentExecutionMode>(
    agent.executionMode,
  );
  const [runtime, setRuntime] = useState<AgentRuntime>(agent.runtime);
  const [cliPermissionMode, setCliPermissionMode] = useState<CliPermissionMode | null>(
    agent.cliPermissionMode ?? null,
  );
  const [promptTemplate, setPromptTemplate] = useState(agent.promptTemplate);
  const [systemPromptTemplate, setSystemPromptTemplate] = useState(
    agent.systemPromptTemplate ?? "",
  );
  const [localTemplates, setLocalTemplates] = useState<LocalTemplate[]>(() =>
    initLocalTemplates(agent.templates),
  );
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [mcpDialogOpen, setMcpDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function handleProviderChange(nextId: string) {
    setAiProviderId(nextId);
    const nextProvider = providers.find((p) => p.id === nextId);
    const nextModels = nextProvider?.models ?? [];
    if (!nextModels.some((m) => m.name === model)) {
      setModel(nextModels[0]?.name ?? "");
    }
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

  async function applyTemplateChanges(): Promise<void> {
    const originalById = new Map(agent.templates.map((t) => [t.id, t]));

    await Promise.all(
      localTemplates.map(async (t) => {
        if (t.deleted) {
          if (t.id) await deleteAgentTemplateRequest(agent.id, t.id);
          return;
        }
        const validated = CreateAgentTemplateSchema.safeParse({
          name: t.name,
          promptTemplate: t.promptTemplate,
        });
        if (!validated.success) return;
        if (!t.id) {
          await createAgentTemplateRequest(agent.id, validated.data);
        } else {
          const orig = originalById.get(t.id);
          if (
            orig &&
            (orig.name !== t.name || orig.promptTemplate !== t.promptTemplate)
          ) {
            await updateAgentTemplateRequest(agent.id, t.id, {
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
      const patch: UpdateAgentInput = {};
      if (name !== agent.name) patch.name = name;
      if (icon !== (agent.icon ?? null)) patch.icon = icon;
      if (aiProviderId !== agent.aiProviderId) patch.aiProviderId = aiProviderId;
      if (model !== agent.model) patch.model = model;
      if (executionMode !== agent.executionMode)
        patch.executionMode = executionMode;
      if (runtime !== agent.runtime) patch.runtime = runtime;
      if (cliPermissionMode !== (agent.cliPermissionMode ?? null))
        patch.cliPermissionMode = cliPermissionMode;
      if (promptTemplate !== agent.promptTemplate)
        patch.promptTemplate = promptTemplate;
      const nextSystemPrompt = systemPromptTemplate.trim();
      const prevSystemPrompt = (agent.systemPromptTemplate ?? "").trim();
      if (nextSystemPrompt !== prevSystemPrompt)
        patch.systemPromptTemplate =
          nextSystemPrompt.length > 0 ? nextSystemPrompt : null;

      if (Object.keys(patch).length > 0) {
        const parsed = UpdateAgentSchema.safeParse(patch);
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? "Invalid input");
          setSubmitting(false);
          return;
        }
        await updateAgentRequest(agent.id, parsed.data);
      }
      await applyTemplateChanges();
      onSaved();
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
        <div className="flex items-center gap-2">
          <AgentIconPicker value={icon} onChange={setIcon} disabled={submitting} />
          <Input
            id="agent-name"
            autoFocus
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
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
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

      <EditNamedTemplatesSection
        templates={localTemplates}
        onAdd={() => setTemplateDialogOpen(true)}
        onUpdate={updateLocalTemplate}
        onRemove={removeLocalTemplate}
      />

      <EditMcpSection
        agent={agent}
        onOpenDialog={() => setMcpDialogOpen(true)}
        onChanged={onSaved}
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
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={submitDisabled}>
          {submitting ? "Saving…" : "Save changes"}
        </Button>
      </div>

      {mcpDialogOpen ? (
        <AgentMcpDialog
          open
          onOpenChange={setMcpDialogOpen}
          agent={agent}
          onChanged={onSaved}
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
    </form>
  );
}

function EditNamedTemplatesSection({
  templates,
  onAdd,
  onUpdate,
  onRemove,
}: {
  templates: LocalTemplate[];
  onAdd: () => void;
  onUpdate: (
    key: string,
    field: "name" | "promptTemplate",
    value: string,
  ) => void;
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
        template instead of the default.
      </p>
      {visible.length === 0 ? (
        <p className="text-xs italic text-muted-foreground">
          No named templates — add one to enable keyword dispatch.
        </p>
      ) : (
        <div className="space-y-3">
          {visible.map((t) => (
            <div
              key={t.key}
              className="space-y-2 rounded-md border border-border/60 bg-muted/20 p-3"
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
                    className="h-7 font-mono text-xs"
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
                <Label htmlFor={`tmpl-body-${t.key}`} className="text-xs">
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

function EditMcpSection({
  agent,
  onOpenDialog,
  onChanged,
}: {
  agent: AgentDTO;
  onOpenDialog: () => void;
  onChanged: () => void;
}) {
  const installed = Boolean(agent.mcp.enabled);
  const installedCount = agent.mcp.allowedTools.length;
  const summary = installed
    ? `Vibe-agent MCP enabled — ${installedCount} tool${installedCount === 1 ? "" : "s"}`
    : "Vibe-agent MCP not installed";

  return (
    <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/30 p-2">
      <div className="text-xs">
        <p className="font-medium">MCP tools</p>
        <p className="text-muted-foreground">
          {summary} · manage 3rd party servers in the same dialog
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={onOpenDialog}
      >
        <Plug className="size-3.5" />
        Manage MCP
      </Button>
    </div>
  );
}

function CopyButton({
  agent,
  fallback,
}: {
  agent: AgentDTO;
  fallback: string;
}) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleCopy() {
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const text = agent.mcp.enabled
        ? JSON.stringify(await getAgentMcpConfigRequest(agent.id), null, 2)
        : fallback;
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to copy mcp.json",
      );
    } finally {
      setLoading(false);
    }
  }

  const title = error ?? (copied ? "Copied" : "Copy mcp.json");

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={handleCopy}
      disabled={loading}
      title={title}
    >
      {copied ? (
        <Check className="size-4 text-emerald-500" />
      ) : (
        <Copy className="size-4" />
      )}
      <span className="sr-only">{title}</span>
    </Button>
  );
}

function renderMcpConfigPreview(agent: AgentDTO): string {
  const tokenPlaceholder = agent.mcp.enabled
    ? `${agent.mcp.apiKeyPrefix ?? ""}…`
    : "<install MCP to generate>";
  const config = {
    mcpServers: {
      vibe: {
        type: "http",
        url: "/api/v1/mcp",
        headers: { Authorization: `Bearer ${tokenPlaceholder}` },
      },
    },
  };
  return JSON.stringify(config, null, 2);
}
