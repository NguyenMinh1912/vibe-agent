"use client";

import { useEffect, useState } from "react";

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
  installAgentMcpRequest,
  listMcpToolsRequest,
  uninstallAgentMcpRequest,
  updateAgentMcpRequest,
} from "@/lib/api-client";
import type {
  AgentDTO,
  McpToolInfo,
} from "@/lib/validations/agent-schema";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // When provided, the dialog hits the agent's MCP endpoints directly
  // (install / update / uninstall). When absent, the dialog is in
  // "form-state" mode and only reports the chosen tools back via
  // onSubmit so the parent form can persist them at agent-create time.
  agent?: AgentDTO;
  // Initial allowlist (used in form-state mode, or to pre-populate when
  // the parent already knows the agent's selection).
  initialAllowedTools?: string[];
  // Form-state mode callback: receives the chosen tool names. Not
  // called in server mode; in server mode the parent listens to
  // onChanged() so it can refresh the agent list.
  onSubmit?: (allowedTools: string[]) => void;
  // Server mode: fired after a successful install/update/uninstall so
  // the parent can refresh.
  onChanged?: () => void;
};

export function AgentMcpDialog({
  open,
  onOpenChange,
  agent,
  initialAllowedTools = [],
  onSubmit,
  onChanged,
}: Props) {
  const isServerMode = Boolean(agent);
  const installed = Boolean(agent?.mcp.enabled);

  const [tools, setTools] = useState<McpToolInfo[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(
    () =>
      new Set(
        agent?.mcp.allowedTools ?? initialAllowedTools,
      ),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch the tool catalog once on mount. The parent unmounts the
  // dialog when `open` flips back to false, so re-opens re-fetch the
  // catalog on a fresh mount — no need to react to `open` here.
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

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    onOpenChange(next);
  }

  async function handleSubmit() {
    setError(null);
    const allowedTools = Array.from(selected);

    if (!isServerMode || !agent) {
      onSubmit?.(allowedTools);
      onOpenChange(false);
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
      onChanged?.();
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Something went wrong",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUninstall() {
    if (!isServerMode || !agent) return;
    setError(null);
    setSubmitting(true);
    try {
      await uninstallAgentMcpRequest(agent.id);
      onChanged?.();
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Something went wrong",
      );
    } finally {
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
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {installed ? "Configure MCP" : "Install MCP"}
          </DialogTitle>
          <DialogDescription>
            Pick the project tools this agent&apos;s Claude Code runs
            may invoke through the bundled MCP server. The configuration
            is wired into the spawned <code>claude</code> CLI
            automatically via <code>--mcp-config</code>; nothing to copy
            by hand.
          </DialogDescription>
        </DialogHeader>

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
            <ul className="space-y-2 rounded-md border border-border/60 p-2">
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
            onClick={() => handleOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || tools === null}
          >
            {submitting ? "Saving…" : submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
