"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

import { EXECUTION_MODE_LABEL } from "@/components/features/agents/agent-display";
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
import { ApiClientError, listAgentsRequest } from "@/lib/api-client";
import { buildAgentPrompt } from "@/lib/sessions/agent-prompt";
import { cn } from "@/lib/utils";
import type { AgentDTO } from "@/lib/validations/agent-schema";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { SessionDTO } from "@/lib/validations/session-schema";

const selectClass = cn(
  "flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-base md:text-sm shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  issue: Pick<IssueDTO, "id" | "key" | "title" | "description">;
  start: (opts?: { agentId?: string }) => Promise<SessionDTO | null>;
  busy: boolean;
  onCreated: (session: SessionDTO) => void;
};

export function StartBuildingDialog({
  open,
  onOpenChange,
  issue,
  start,
  busy,
  onCreated,
}: Props) {
  const [agents, setAgents] = useState<AgentDTO[] | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const loadingAgents = open && agents === null && error === null;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listAgentsRequest({ pageSize: 100 })
      .then((items) => {
        if (cancelled) return;
        setAgents(items);
        setSelectedAgentId(items[0]?.id ?? "");
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError ? err.message : "Failed to load agents",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  function handleOpenChange(next: boolean) {
    if (busy) return;
    if (!next) {
      setAgents(null);
      setSelectedAgentId("");
      setError(null);
    }
    onOpenChange(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedAgentId) return;
    setError(null);
    const session = await start({ agentId: selectedAgentId });
    if (!session) return;
    onCreated(session);
    onOpenChange(false);
    setAgents(null);
    setSelectedAgentId("");
  }

  const selectedAgent = agents?.find((a) => a.id === selectedAgentId) ?? null;
  const promptPreview = selectedAgent
    ? buildAgentPrompt(selectedAgent.promptTemplate, {
        issue_id: issue.id,
        issue_key: issue.key,
        title: issue.title,
        description: issue.description ?? "",
        user_message: "",
        project_id: "",
        project_name: "",
        agent_id: selectedAgent.id,
        agent_name: selectedAgent.name,
        agent_model: selectedAgent.model,
        agent_execution_mode: selectedAgent.executionMode,
        // The doc index is resolved server-side at launch (the client can't
        // query the DB), so the preview shows a placeholder.
        issue_docs: "(issue knowledge docs are listed here at run time)",
      })
    : "";
  const hasAgents = (agents?.length ?? 0) > 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Start building</DialogTitle>
          <DialogDescription>
            Pick an agent to run on this issue. Templates support{" "}
            <code>{"{{title}}"}</code>, <code>{"{{description}}"}</code>,{" "}
            <code>{"{{issue_id}}"}</code>, <code>{"{{issue_key}}"}</code>,{" "}
            <code>{"{{user_message}}"}</code>, <code>{"{{project_id}}"}</code>,{" "}
            <code>{"{{project_name}}"}</code>, <code>{"{{agent_id}}"}</code>,{" "}
            <code>{"{{agent_name}}"}</code>, <code>{"{{agent_model}}"}</code>,{" "}
            <code>{"{{agent_execution_mode}}"}</code>, and{" "}
            <code>{"{{issue_docs}}"}</code>.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          {loadingAgents ? (
            <p className="text-sm text-muted-foreground">Loading agents…</p>
          ) : !hasAgents ? (
            <div className="rounded-md border border-dashed border-border/60 p-4 text-sm">
              <p className="text-muted-foreground">
                No agents yet. Create one to start building.
              </p>
              <Button asChild variant="link" className="h-auto px-0 py-1">
                <Link href="/agents">Manage agents →</Link>
              </Button>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="start-agent">Agent</Label>
                <select
                  id="start-agent"
                  className={selectClass}
                  value={selectedAgentId}
                  onChange={(e) => setSelectedAgentId(e.target.value)}
                >
                  {agents!.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.model} ·{" "}
                      {EXECUTION_MODE_LABEL[a.executionMode]}
                    </option>
                  ))}
                </select>
              </div>
              <details className="rounded-md border border-border/60 p-2 text-sm">
                <summary className="cursor-pointer select-none text-muted-foreground">
                  Preview prompt
                </summary>
                <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-muted/40 p-2 text-xs">
                  {promptPreview}
                </pre>
              </details>
            </>
          )}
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
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={busy || loadingAgents || !hasAgents || !selectedAgentId}
            >
              {busy ? "Starting…" : "Start building"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
