"use client";

import { Bot, Check, Copy, Pencil, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { getAgentMcpConfigRequest } from "@/lib/api-client/agents";
import { ApiClientError } from "@/lib/api-client/fetch";
import { formatDateTime } from "@/lib/date-format";
import type { AgentDTO } from "@/lib/validations/agent-schema";
import type { AiProviderDTO } from "@/lib/validations/ai-provider-schema";

import { EXECUTION_MODE_LABEL } from "./agent-display";

type Props = {
  agent: AgentDTO | null;
  providers: AiProviderDTO[];
  onClose: () => void;
  onEdit: (agent: AgentDTO) => void;
  onDelete: (agent: AgentDTO) => void;
};

export function AgentDetailDrawer({
  agent,
  providers,
  onClose,
  onEdit,
  onDelete,
}: Props) {
  return (
    <Sheet
      open={agent !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="flex flex-col p-0 sm:max-w-[560px]"
        aria-describedby={undefined}
      >
        <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            Agent
          </p>
          <div className="flex items-center gap-1">
            {agent ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onEdit(agent)}
                  title="Edit agent"
                >
                  <Pencil className="size-4" />
                  <span className="sr-only">Edit agent</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onDelete(agent)}
                  title="Delete agent"
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                  <span className="sr-only">Delete agent</span>
                </Button>
                <span aria-hidden className="mx-1 h-4 w-px bg-border/60" />
              </>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              title="Close"
            >
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </Button>
          </div>
        </div>

        {agent ? (
          <DrawerBody agent={agent} providers={providers} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
            <SheetTitle className="text-base">Agent not found</SheetTitle>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function DrawerBody({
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
    <div className="flex-1 space-y-5 overflow-y-auto p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
          <Bot className="size-4 text-muted-foreground" />
        </span>
        <div className="min-w-0 flex-1">
          <SheetTitle className="text-lg leading-tight">
            {agent.name}
          </SheetTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {provider ? `via ${provider.name}` : "Provider missing"}
          </p>
        </div>
      </div>

      <dl className="grid grid-cols-[7rem_1fr] items-center gap-y-2 text-sm">
        <dt className="text-muted-foreground">Model</dt>
        <dd className="font-mono text-xs">{modelLabel}</dd>
        <dt className="text-muted-foreground">Mode</dt>
        <dd>{EXECUTION_MODE_LABEL[agent.executionMode]}</dd>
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
        <dt className="text-muted-foreground">Updated</dt>
        <dd className="text-xs text-muted-foreground">
          {formatDateTime(agent.updatedAt)}
        </dd>
        <dt className="text-muted-foreground">Created</dt>
        <dd className="text-xs text-muted-foreground">
          {formatDateTime(agent.createdAt)}
        </dd>
      </dl>

      <section className="space-y-2">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          Prompt template
        </p>
        <pre className="whitespace-pre-wrap rounded-md border border-border/60 bg-muted/30 p-3 text-xs leading-relaxed">
          {agent.promptTemplate}
        </pre>
      </section>

      {agent.templates.length > 0 ? (
        <section className="space-y-2">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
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
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            mcp.json
          </p>
          <CopyButton agent={agent} fallback={mcpConfig} />
        </div>
        {agent.mcp.enabled ? (
          <p className="text-xs text-muted-foreground">
            Rendered into the spawned <code>claude</code> CLI at session
            launch. The bearer token is shown as its prefix only —{" "}
            <code className="font-mono">{agent.mcp.apiKeyPrefix}…</code> — the
            full token never leaves the server.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            MCP is not installed for this agent. Install MCP to populate
            this file.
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

// When MCP is installed, the click fetches the rendered mcp.json from the
// server (which includes the plaintext bearer token) and copies that. When
// MCP is not installed there is nothing to fetch, so it falls back to the
// redacted preview so the copy still produces a useful template.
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

// Mirror src/server/agents/mcp.service.ts#renderMcpConfig but redact the
// bearer token to its public prefix. The plaintext token only exists
// server-side; the DTO never carries it, so this drawer can only show
// the shape and the prefix.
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
