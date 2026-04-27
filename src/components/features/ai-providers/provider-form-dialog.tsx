"use client";

import { Plus, Trash2 } from "lucide-react";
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
import {
  ApiClientError,
  createAiProviderRequest,
  updateAiProviderRequest,
} from "@/lib/api-client";
import {
  CreateAiProviderSchema,
  UpdateAiProviderSchema,
  type AiProviderDTO,
  type ProviderModelInput,
  type UpdateAiProviderInput,
} from "@/lib/validations/ai-provider-schema";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  provider?: AiProviderDTO;
};

type ModelRow = {
  name: string;
  displayName: string;
  contextWindow: string; // string in form state, coerced on submit
};

function emptyModelRow(): ModelRow {
  return { name: "", displayName: "", contextWindow: "200000" };
}

function toFormRows(provider: AiProviderDTO | undefined): ModelRow[] {
  if (!provider || provider.models.length === 0) return [emptyModelRow()];
  return provider.models.map((m) => ({
    name: m.name,
    displayName: m.displayName,
    contextWindow: String(m.contextWindow),
  }));
}

function rowsToInput(rows: ModelRow[]): ProviderModelInput[] {
  return rows
    .filter((r) => r.name.trim() || r.displayName.trim())
    .map((r) => ({
      name: r.name.trim(),
      displayName: r.displayName.trim(),
      contextWindow: Number(r.contextWindow),
    }));
}

export function ProviderFormDialog({ open, onOpenChange, provider }: Props) {
  const router = useRouter();
  const isEdit = Boolean(provider);

  const [name, setName] = useState(provider?.name ?? "");
  const [claudeConfigDir, setClaudeConfigDir] = useState(
    provider?.claudeConfigDir ?? "",
  );
  const [models, setModels] = useState<ModelRow[]>(toFormRows(provider));
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function updateRow(index: number, patch: Partial<ModelRow>) {
    setModels((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  function addRow() {
    setModels((prev) => [...prev, emptyModelRow()]);
  }

  function removeRow(index: number) {
    setModels((prev) =>
      prev.length === 1 ? prev : prev.filter((_, i) => i !== index),
    );
  }

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    onOpenChange(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const cleanedModels = rowsToInput(models);
    const trimmedConfigDir = claudeConfigDir.trim();
    const configDirValue =
      trimmedConfigDir.length > 0 ? trimmedConfigDir : null;

    try {
      if (isEdit && provider) {
        const patch: UpdateAiProviderInput = {};
        if (name !== provider.name) patch.name = name;
        if (
          (configDirValue ?? null) !== (provider.claudeConfigDir ?? null)
        ) {
          patch.claudeConfigDir = configDirValue;
        }
        // Always send models if any changed; cheap to compare by JSON.
        const currentModels = provider.models.map((m) => ({
          name: m.name,
          displayName: m.displayName,
          contextWindow: m.contextWindow,
        }));
        if (
          JSON.stringify(currentModels) !== JSON.stringify(cleanedModels)
        ) {
          patch.models = cleanedModels;
        }

        if (Object.keys(patch).length === 0) {
          onOpenChange(false);
          return;
        }
        const parsed = UpdateAiProviderSchema.safeParse(patch);
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? "Invalid input");
          setSubmitting(false);
          return;
        }
        await updateAiProviderRequest(provider.id, parsed.data);
      } else {
        const parsed = CreateAiProviderSchema.safeParse({
          name,
          claudeConfigDir: configDirValue,
          models: cleanedModels,
        });
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? "Invalid input");
          setSubmitting(false);
          return;
        }
        await createAiProviderRequest(parsed.data);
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
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Edit AI provider" : "New AI provider"}
          </DialogTitle>
          <DialogDescription>
            A provider groups a Claude config directory with the models it
            exposes. Agents pick one provider and one of its models.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <Label htmlFor="provider-name">Name</Label>
            <Input
              id="provider-name"
              autoFocus
              placeholder="Personal Claude"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={100}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="provider-claude-config-dir">
              Claude config directory
            </Label>
            <Input
              id="provider-claude-config-dir"
              value={claudeConfigDir}
              onChange={(e) => setClaudeConfigDir(e.target.value)}
              maxLength={1024}
              spellCheck={false}
              autoComplete="off"
              placeholder="/home/user/.config/claude"
            />
            <p className="text-xs text-muted-foreground">
              Absolute path to a Claude Code config directory. Leave empty to
              use the default. Lets you switch API keys or MCP servers per
              provider.
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Models</Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={addRow}
              >
                <Plus className="size-3.5" />
                Add model
              </Button>
            </div>
            <div className="space-y-2">
              {models.map((row, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[1fr_1fr_120px_auto] gap-2 items-start"
                >
                  <Input
                    aria-label={`Model id ${i + 1}`}
                    placeholder="claude-opus-4-7"
                    value={row.name}
                    onChange={(e) =>
                      updateRow(i, { name: e.target.value })
                    }
                    maxLength={100}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <Input
                    aria-label={`Display name ${i + 1}`}
                    placeholder="Claude Opus 4.7"
                    value={row.displayName}
                    onChange={(e) =>
                      updateRow(i, { displayName: e.target.value })
                    }
                    maxLength={100}
                  />
                  <Input
                    aria-label={`Context window ${i + 1}`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    placeholder="200000"
                    value={row.contextWindow}
                    onChange={(e) =>
                      updateRow(i, { contextWindow: e.target.value })
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove model ${i + 1}`}
                    disabled={models.length === 1}
                    onClick={() => removeRow(i)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Model id is the value passed to <code>--model</code>. Display
              name is shown in the agent picker. Context window is in tokens.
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
                  : "Create provider"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
