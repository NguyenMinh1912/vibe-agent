"use client";

import { Plug, Plus, RefreshCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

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
  ApiClientError,
  listAgentMcpServersRequest,
  listMcpServersRequest,
  listMcpServerToolsRequest,
  removeAgentMcpServerRequest,
  setAgentMcpServerToolsRequest,
} from "@/lib/api-client";
import type {
  AgentMcpServerDTO,
  McpServerDTO,
  McpServerToolInfo,
} from "@/lib/validations/mcp-server-schema";

type Props = {
  agentId: string;
};

export function AgentMcpServersSection({ agentId }: Props) {
  const [links, setLinks] = useState<AgentMcpServerDTO[]>([]);
  const [servers, setServers] = useState<McpServerDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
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

  const linkedById = new Map(links.map((l) => [l.serverId, l]));
  const unlinkedEnabled = servers.filter(
    (s) => s.enabled && !linkedById.has(s.id),
  );

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            3rd party MCP servers
          </p>
          <p className="text-xs text-muted-foreground">
            Tools from linked servers are exposed via{" "}
            <code className="font-mono">{`<slug>__<tool>`}</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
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
        </div>
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : servers.length === 0 ? (
        <p className="text-xs italic text-muted-foreground">
          No MCP servers configured. Add one under{" "}
          <a className="underline" href="/mcp-servers">
            Settings → MCP Servers
          </a>
          .
        </p>
      ) : (
        <div className="space-y-2">
          {links.length === 0 ? (
            <p className="text-xs italic text-muted-foreground">
              No servers linked yet.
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
                  onChanged={refresh}
                />
              );
            })
          )}

          {unlinkedEnabled.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-muted-foreground">Add:</span>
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
        </div>
      )}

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
            refresh();
          }}
        />
      ) : null}
    </section>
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
        err instanceof ApiClientError ? err.message : "Failed to remove server",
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
            No tools selected — server is linked but the agent can&apos;t call
            anything from it.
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
