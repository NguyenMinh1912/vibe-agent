"use client";

import { type FormEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  CreateAgentTemplateSchema,
  type CreateAgentTemplateInput,
} from "@/lib/validations/agent-schema";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (template: CreateAgentTemplateInput) => void;
};

export function AgentTemplateDialog({ open, onOpenChange, onSave }: Props) {
  const [name, setName] = useState("");
  const [promptTemplate, setPromptTemplate] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleOpenChange(next: boolean) {
    if (!next) {
      setName("");
      setPromptTemplate("");
      setError(null);
    }
    onOpenChange(next);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = CreateAgentTemplateSchema.safeParse({ name, promptTemplate });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }
    onSave(parsed.data);
    handleOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add prompt template</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <Label htmlFor="tpl-name">Template name</Label>
            <Input
              id="tpl-name"
              autoFocus
              placeholder="e.g. build, plan, review"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={50}
            />
            <p className="text-xs text-muted-foreground">
              Lowercase letters, digits, hyphens, or underscores.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="tpl-content">Template content</Label>
            <Textarea
              id="tpl-content"
              placeholder={"You are a senior engineer.\n\n# Task: {{title}}\n\n{{description}}"}
              value={promptTemplate}
              onChange={(e) => setPromptTemplate(e.target.value)}
              required
              maxLength={10_000}
              rows={8}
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
            >
              Cancel
            </Button>
            <Button type="submit">Add template</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
