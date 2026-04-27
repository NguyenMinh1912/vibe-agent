"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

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
import type { AgentModel } from "@/lib/validations/session-schema";
import { cn } from "@/lib/utils";

import {
  EXECUTION_MODE_LABEL,
  EXECUTION_MODE_OPTIONS,
  MODEL_LABEL,
  MODEL_OPTIONS,
} from "./agent-display";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When provided, the dialog edits this agent. Otherwise, it creates a new one. */
  agent?: AgentDTO;
};

const selectClass = cn(
  "flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

export function AgentFormDialog({ open, onOpenChange, agent }: Props) {
  const router = useRouter();
  const isEdit = Boolean(agent);

  const [name, setName] = useState(agent?.name ?? "");
  const [model, setModel] = useState<AgentModel>(
    agent?.model ?? "claude-sonnet-4-6",
  );
  const [executionMode, setExecutionMode] = useState<AgentExecutionMode>(
    agent?.executionMode ?? "execute",
  );
  const [promptTemplate, setPromptTemplate] = useState(
    agent?.promptTemplate ?? "",
  );
  const [claudeConfigDir, setClaudeConfigDir] = useState(
    agent?.claudeConfigDir ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
        if (model !== agent.model) patch.model = model;
        if (executionMode !== agent.executionMode)
          patch.executionMode = executionMode;
        if (promptTemplate !== agent.promptTemplate)
          patch.promptTemplate = promptTemplate;
        if (claudeConfigDir !== (agent.claudeConfigDir ?? ""))
          patch.claudeConfigDir =
            claudeConfigDir.trim().length > 0 ? claudeConfigDir : null;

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
          model,
          executionMode,
          promptTemplate,
          claudeConfigDir:
            claudeConfigDir.trim().length > 0 ? claudeConfigDir : null,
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

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit agent" : "New agent"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update the agent's name, model, execution mode, or prompt template."
              : "Define a reusable agent with a model, execution mode, and prompt template."}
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
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="agent-model">Model</Label>
              <select
                id="agent-model"
                className={selectClass}
                value={model}
                onChange={(e) => setModel(e.target.value as AgentModel)}
              >
                {MODEL_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {MODEL_LABEL[m]}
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

          <div className="space-y-2">
            <Label htmlFor="agent-claude-config-dir">Claude config directory</Label>
            <Input
              id="agent-claude-config-dir"
              value={claudeConfigDir}
              onChange={(e) => setClaudeConfigDir(e.target.value)}
              maxLength={1024}
              spellCheck={false}
              autoComplete="off"
              placeholder="/home/user/.config/claude"
            />
            <p className="text-xs text-muted-foreground">
              Absolute path to the Claude Code configuration directory. Leave
              empty to use the default. This allows using different API keys
              or custom MCP servers per agent.
            </p>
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
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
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
      </DialogContent>
    </Dialog>
  );
}
