"use client";

import { useState, type FormEvent } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiClientError, cloneAgentRequest } from "@/lib/api-client";
import {
  CloneAgentSchema,
  type AgentDTO,
} from "@/lib/validations/agent-schema";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agent: AgentDTO;
  onCloned: (clone: AgentDTO) => void;
};

export function CloneAgentDialog({
  open,
  onOpenChange,
  agent,
  onCloned,
}: Props) {
  const [name, setName] = useState(`${agent.name} (copy)`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);

    const parsed = CloneAgentSchema.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid name");
      return;
    }

    setBusy(true);
    try {
      const clone = await cloneAgentRequest(agent.id, parsed.data);
      onCloned(clone);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to clone agent",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <DialogHeader>
            <DialogTitle>Clone agent</DialogTitle>
            <DialogDescription>
              Creates a new agent with the same provider, model, prompt, named
              templates, and MCP allowlist. A fresh MCP token is minted if the
              source has MCP installed.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-4">
            <Label htmlFor="clone-agent-name">Name</Label>
            <Input
              id="clone-agent-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={100}
              disabled={busy}
            />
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
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Cloning…" : "Clone"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
