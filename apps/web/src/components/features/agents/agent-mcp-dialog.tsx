"use client";

import { Plug, Plus, RefreshCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { McpServerFormDialog } from "@/components/features/mcp-servers/mcp-server-form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  ApiClientError,
  installAgentMcpRequest,
  listAgentMcpServersRequest,
  listMcpServerToolsRequest,
  listMcpServersRequest,
  listMcpToolsRequest,
  removeAgentMcpServerRequest,
  setAgentMcpServerToolsRequest,
  uninstallAgentMcpRequest,
  updateAgentMcpRequest,
} from "@/lib/api-client";
import type {
  AgentDTO,
  McpToolInfo,
} from "@/lib/validations/agent-schema";
import type {
  AgentMcpServerDTO,
  McpServerDTO,
  McpServerToolInfo,
} from "@/lib/validations/mcp-server-schema";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // When provided, the dialog hits the agent's MCP endpoints directly
  // (install / update / uninstall). When absent, the dialog is in
  // "form-state" mode and only reports the chosen system tools back via
  // onSubmit so the parent form can persist them at agent-create time.
  // The 3rd-party servers tab requires an agent and is disabled in
  // form-state mode.
  agent?: AgentDTO;
  // Initial allowlist (used in form-state mode, or to pre-populate when
  // the parent already knows the agent's selection).
  initialAllowedTools?: string[];
  // Form-state mode callback: receives the chosen system tool names.
  // Not called in server mode; in server mode the parent listens to
  // onChanged() so it can refresh the agent list.
  onSubmit?: (allowedTools: string[]) => void;
  // Server mode: fired after a successful install/update/uninstall, or
  // any 3rd-party server change, so the parent can refresh.
  onChanged?: () => void;
};

type TabKey = "system" | "third-party";

export function AgentMcpDialog({
  open,
  onOpenChange,
  agent,
  initialAllowedTools = [],
  onSubmit,
  onChanged,
}: Props) {
  const isServerMode = Boolean(agent);
  const [tab, setTab] = useState<TabKey>("system");

  function handleOpenChange(next: boolean) {
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>MCP tools</DialogTitle>
          <DialogDescription>
            Pick which MCP tools this agent can call. Vibe-agent project
            tools live under the bundled server; 3rd-party servers are
            registered separately and linked per agent.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as TabKey)}
          className="gap-4"
        >
          <TabsList>
            <TabsTrigger value="system">Vibe-agent tools</TabsTrigger>
            <TabsTrigger value="third-party">3rd party servers</TabsTrigger>
          </TabsList>

          <TabsContent value="system" className="space-y-3" forceMount>
            <SystemToolsTab
              agent={agent}
              initialAllowedTools={initialAllowedTools}
              onSubmit={(tools) => {
                onSubmit?.(tools);
                onOpenChange(false);
              }}
              onChanged={() => {
                onChanged?.();
                onOpenChange(false);
              }}
              onCancel={() => onOpenChange(false)}
            />
          </TabsContent>

          <TabsContent value="third-party" className="space-y-3" forceMount>
            {isServerMode && agent ? (
              <ThirdPartyServersTab
                agentId={agent.id}
                onChanged={onChanged}
                onClose={() => onOpenChange(false)}
              />
            ) : (
              <p className="rounded-md border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
                Save the agent first to link 3rd-party MCP servers.
              </p>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function SystemToolsTab({
  agent,
  initialAllowedTools,
  onSubmit,
  onChanged,
  onCancel,
}: {
  agent: AgentDTO | undefined;
  initialAllowedTools: string[];
  onSubmit: (allowedTools: string[]) => void;
  onChanged: () => void;
  onCancel: () => void;
}) {
  const isServerMode = Boolean(agent);
  const installed = Boolean(agent?.mcp.enabled);

  const [tools, setTools] = useState<McpToolInfo[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(agent?.mcp.allowedTools ?? initialAllowedTools),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listMcpToolsRequest()
      .then((res) => {
        if (!cancelled) setTools(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to load MCP tools",
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function toggle(name: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  async function handleSave() {
    setError(null);
    const allowedTools = Array.from(selected);

    if (!isServerMode || !agent) {
      onSubmit(allowedTools);
      return;
    }

    setSubmitting(true);
    try {
      if (allowedTools.length === 0) {
        if (installed) {
          await uninstallAgentMcpRequest(agent.id);
        }
      } else if (installed) {
        await updateAgentMcpRequest(agent.id, { allowedTools });
      } else {
        await installAgentMcpRequest(agent.id, { allowedTools });
      }
      onChanged();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  async function handleUninstall() {
    if (!isServerMode || !agent) return;
    setError(null);
    setSubmitting(true);
    try {
      await uninstallAgentMcpRequest(agent.id);
      onChanged();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  const submitLabel = isServerMode
    ? installed
      ? selected.size === 0
        ? "Uninstall MCP"
        : "Save MCP"
      : "Install MCP"
    : "Done";

  return (
    <>
      <div className="space-y-3">
        <Label>Available tools</Label>
        {loadError ? (
          <p className="text-sm text-destructive">{loadError}</p>
        ) : null}
        {tools === null && !loadError ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : null}
        {tools && tools.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No MCP tools are registered on this server.
          </p>
        ) : null}
        {tools && tools.length > 0 ? (
          <ul className="max-h-96 space-y-2 overflow-y-auto rounded-md border border-border/60 p-2">
            {tools.map((t) => {
              const id = `mcp-tool-${t.name}`;
              return (
                <li key={t.name} className="flex items-start gap-2">
                  <input
                    id={id}
                    type="checkbox"
                    className="mt-1 size-4 rounded border-input"
                    checked={selected.has(t.name)}
                    onChange={() => toggle(t.name)}
                    disabled={submitting}
                  />
                  <label htmlFor={id} className="flex-1 text-sm">
                    <span className="font-mono text-xs">{t.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {t.description}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        ) : null}

        {isServerMode && installed && agent?.mcp.apiKeyPrefix ? (
          <p className="text-xs text-muted-foreground">
            MCP installed. Token prefix:{" "}
            <code className="font-mono">{agent.mcp.apiKeyPrefix}…</code>
          </p>
        ) : null}

        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <DialogFooter className="gap-2">
        {isServerMode && installed ? (
          <Button
            type="button"
            variant="ghost"
            onClick={handleUninstall}
            disabled={submitting}
            className="mr-auto text-destructive hover:text-destructive"
          >
            Uninstall
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button
          type="button"
          onClick={handleSave}
          disabled={submitting || tools === null}
        >
          {submitting ? "Saving…" : submitLabel}
        </Button>
      </DialogFooter>
    </>
  );
}

function ThirdPartyServersTab({
  agentId,
  onChanged,
  onClose,
}: {
  agentId: string;
  onChanged?: () => void;
  onClose: () => void;
}) {
  const [links, setLinks] = useState<AgentMcpServerDTO[]>([]);
  const [servers, setServers] = useState<McpServerDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editor, setEditor] = useState<{
    server: McpServerDTO;
    current: AgentMcpServerDTO | null;
  } | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [linkRows, serverRows] = await Promise.all([
        listAgentMcpServersRequest(agentId),
        listMcpServersRequest({ page: 1, pageSize: 50 }),
      ]);
      setLinks(linkRows);
      setServers(serverRows);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load MCP servers",
      );
    } finally {
      setLoading(false);
    }
  }, [agentId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function notifyParent() {
    onChanged?.();
  }

  const linkedById = new Map(links.map((l) => [l.serverId, l]));
  const unlinkedEnabled = servers.filter(
    (s) => s.enabled && !linkedById.has(s.id),
  );

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Tools from linked servers are exposed to the agent as{" "}
          <code className="font-mono">{`<slug>__<tool>`}</code>.
        </p>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={refresh}
            disabled={loading}
            aria-label="Refresh"
          >
            <RefreshCcw className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="size-3.5" />
            Add MCP server
          </Button>
        </div>
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <div className="max-h-96 space-y-2 overflow-y-auto rounded-md border border-border/60 p-2">
        {loading ? (
          <p className="p-2 text-xs text-muted-foreground">Loading…</p>
        ) : servers.length === 0 ? (
          <p className="p-2 text-xs italic text-muted-foreground">
            No MCP servers configured yet. Click &ldquo;Add MCP server&rdquo;
            to register one.
          </p>
        ) : (
          <>
            {links.length === 0 ? (
              <p className="p-2 text-xs italic text-muted-foreground">
                No servers linked to this agent yet.
              </p>
            ) : (
              links.map((link) => {
                const server = servers.find((s) => s.id === link.serverId);
                if (!server) return null;
                return (
                  <LinkedServerRow
                    key={link.serverId}
                    agentId={agentId}
                    server={server}
                    link={link}
                    onEdit={() => setEditor({ server, current: link })}
                    onChanged={() => {
                      notifyParent();
                      refresh();
                    }}
                  />
                );
              })
            )}

            {unlinkedEnabled.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 px-1 pt-1">
                <span className="text-xs text-muted-foreground">Link:</span>
                {unlinkedEnabled.map((server) => (
                  <Button
                    key={server.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditor({ server, current: null })}
                  >
                    <Plus className="size-3.5" />
                    {server.name}
                  </Button>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>

      {addOpen ? (
        <McpServerFormDialog
          open
          onOpenChange={(o) => {
            setAddOpen(o);
            if (!o) refresh();
          }}
        />
      ) : null}

      {editor ? (
        <AgentMcpServerToolEditor
          key={editor.server.id + (editor.current?.allowedTools.length ?? 0)}
          open
          onOpenChange={(o) => {
            if (!o) setEditor(null);
          }}
          agentId={agentId}
          server={editor.server}
          current={editor.current}
          onSaved={() => {
            setEditor(null);
            notifyParent();
            refresh();
          }}
        />
      ) : null}
    </>
  );
}

function LinkedServerRow({
  agentId,
  server,
  link,
  onEdit,
  onChanged,
}: {
  agentId: string;
  server: McpServerDTO;
  link: AgentMcpServerDTO;
  onEdit: () => void;
  onChanged: () => void;
}) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setRemoving(true);
    setError(null);
    try {
      await removeAgentMcpServerRequest(agentId, server.id);
      onChanged();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to remove server",
      );
      setRemoving(false);
    }
  }

  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-border/60 bg-muted/20 p-3">
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-2">
          <Plug className="size-3.5 text-muted-foreground" />
          <span className="text-sm font-medium">{server.name}</span>
          <code className="font-mono text-xs text-muted-foreground">
            {server.slug}
          </code>
          {!server.enabled ? (
            <Badge variant="secondary">Disabled</Badge>
          ) : null}
        </div>
        {link.allowedTools.length === 0 ? (
          <p className="text-xs italic text-muted-foreground">
            No tools selected — server is linked but the agent can&apos;t
            call anything from it.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {link.allowedTools.map((tool) => (
              <span
                key={tool}
                className="rounded-md border border-border/60 bg-background px-1.5 py-0.5 font-mono text-[11px]"
              >
                {tool}
              </span>
            ))}
          </div>
        )}
        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button type="button" size="sm" variant="outline" onClick={onEdit}>
          Edit
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="text-destructive hover:text-destructive"
          onClick={remove}
          disabled={removing}
          aria-label="Unlink server"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

function AgentMcpServerToolEditor({
  open,
  onOpenChange,
  agentId,
  server,
  current,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentId: string;
  server: McpServerDTO;
  current: AgentMcpServerDTO | null;
  onSaved: () => void;
}) {
  const [tools, setTools] = useState<McpServerToolInfo[]>([]);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(current?.allowedTools ?? []),
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTools = useCallback(
    async (opts: { refresh?: boolean } = {}) => {
      setError(null);
      if (opts.refresh) setRefreshing(true);
      else setLoading(true);
      try {
        const upstream = await listMcpServerToolsRequest(server.id, opts);
        setTools(upstream);
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to load tools from server",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [server.id],
  );

  useEffect(() => {
    loadTools();
  }, [loadTools]);

  function toggle(name: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function selectAll() {
    setSelected(new Set(tools.map((t) => t.name)));
  }

  function clearAll() {
    setSelected(new Set());
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await setAgentMcpServerToolsRequest(agentId, server.id, {
        allowedTools: [...selected],
      });
      onSaved();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to save selection",
      );
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{server.name} — select tools</DialogTitle>
          <DialogDescription>
            Tools selected here are exposed to the agent as{" "}
            <code className="font-mono">{server.slug}__&lt;name&gt;</code>.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={selectAll}
              disabled={loading || tools.length === 0}
            >
              Select all
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={clearAll}
              disabled={loading || selected.size === 0}
            >
              Clear
            </Button>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => loadTools({ refresh: true })}
            disabled={refreshing || loading}
            aria-label="Refresh tools"
          >
            <RefreshCcw className="size-3.5" />
          </Button>
        </div>

        <div className="max-h-72 overflow-y-auto rounded-md border border-border/60">
          {loading ? (
            <p className="p-3 text-xs text-muted-foreground">
              Loading tools…
            </p>
          ) : tools.length === 0 ? (
            <p className="p-3 text-xs italic text-muted-foreground">
              No tools advertised by this server.
            </p>
          ) : (
            <ul className="divide-y divide-border/60">
              {tools.map((t) => (
                <li
                  key={t.name}
                  className="flex items-start gap-2 px-3 py-2 text-sm"
                >
                  <input
                    id={`tool-${t.name}`}
                    type="checkbox"
                    className="mt-1"
                    checked={selected.has(t.name)}
                    onChange={() => toggle(t.name)}
                  />
                  <div className="min-w-0">
                    <Label
                      htmlFor={`tool-${t.name}`}
                      className="block font-mono text-xs"
                    >
                      {t.name}
                    </Label>
                    {t.description ? (
                      <p className="text-xs text-muted-foreground">
                        {t.description}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="button" onClick={save} disabled={saving || loading}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
