"use client";

import { Eye, EyeOff, Plus, Trash2 } from "lucide-react";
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
import { cn } from "@/lib/utils";
import {
  CreateAiProviderSchema,
  UpdateAiProviderSchema,
  type AiProviderDTO,
  type ProviderKind,
  type ProviderModelInput,
  type UpdateAiProviderInput,
} from "@/lib/validations/ai-provider-schema";

const selectClass = cn(
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-base md:text-sm shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  provider?: AiProviderDTO;
  defaultKind?: ProviderKind;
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

export function ProviderFormDialog({
  open,
  onOpenChange,
  provider,
  defaultKind,
}: Props) {
  const router = useRouter();
  const isEdit = Boolean(provider);

  const [name, setName] = useState(provider?.name ?? "");
  const [kind, setKind] = useState<ProviderKind>(
    provider?.kind ?? defaultKind ?? "claude",
  );
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? "");
  const [codexHome, setCodexHome] = useState(provider?.codexHome ?? "");
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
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
    const trimmedBaseUrl = baseUrl.trim();
    const baseUrlValue = trimmedBaseUrl.length > 0 ? trimmedBaseUrl : null;
    const trimmedApiKey = apiKey.trim();
    const apiKeyValue = trimmedApiKey.length > 0 ? trimmedApiKey : null;
    const trimmedCodexHome = codexHome.trim();
    const codexHomeValue =
      trimmedCodexHome.length > 0 ? trimmedCodexHome : null;

    try {
      if (isEdit && provider) {
        const patch: UpdateAiProviderInput = {};
        if (name !== provider.name) patch.name = name;
        if (kind !== provider.kind) patch.kind = kind;
        if ((baseUrlValue ?? null) !== (provider.baseUrl ?? null)) {
          patch.baseUrl = baseUrlValue;
        }
        if ((codexHomeValue ?? null) !== (provider.codexHome ?? null)) {
          patch.codexHome = codexHomeValue;
        }
        if (apiKeyValue !== null) {
          patch.apiKey = apiKeyValue;
        }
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
          kind,
          baseUrl: kind === "claude" ? baseUrlValue : null,
          apiKey: kind === "claude" ? apiKeyValue : null,
          codexHome: kind === "codex" ? codexHomeValue : null,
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
            {isEdit
              ? "Update provider settings. Leave API key empty to keep the existing one."
              : kind === "codex"
                ? "Codex providers authenticate through their CODEX_HOME."
                : "A config folder will be created automatically for this provider."}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <Label htmlFor="provider-name">Name</Label>
            <Input
              id="provider-name"
              autoFocus
              placeholder="My Custom Provider"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={100}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="provider-kind">Coding agent</Label>
            <select
              id="provider-kind"
              className={selectClass}
              value={kind}
              onChange={(e) => setKind(e.target.value as ProviderKind)}
            >
              <option value="claude">Claude</option>
              <option value="codex">Codex</option>
            </select>
            <p className="text-xs text-muted-foreground">
              Which coding agent this provider&apos;s models are for. Groups it
              under Claude or Codex in the sidebar.
            </p>
          </div>

          {kind === "claude" ? (
          <>
          <div className="space-y-2">
            <Label htmlFor="provider-base-url">Base URL</Label>
            <Input
              id="provider-base-url"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              maxLength={2048}
              spellCheck={false}
              autoComplete="off"
              placeholder="https://api.anthropic.com"
            />
            <p className="text-xs text-muted-foreground">
              API base URL for this provider. Leave empty to use the default
              Anthropic endpoint.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="provider-api-key">API Key</Label>
            <div className="relative">
              <Input
                id="provider-api-key"
                type={showApiKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                maxLength={512}
                spellCheck={false}
                autoComplete="off"
                placeholder={isEdit ? "Enter new key to replace existing" : "sk-ant-…"}
                className="pr-9"
              />
              <button
                type="button"
                aria-label={showApiKey ? "Hide API key" : "Show API key"}
                onClick={() => setShowApiKey((v) => !v)}
                className="absolute inset-y-0 right-0 flex items-center px-2.5 text-muted-foreground hover:text-foreground"
              >
                {showApiKey ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Stored in the provider&apos;s config folder, not in the database.
            </p>
          </div>

          {isEdit && provider?.claudeConfigDir ? (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                Config directory
              </Label>
              <p className="font-mono text-xs text-muted-foreground break-all">
                {provider.claudeConfigDir}
              </p>
            </div>
          ) : null}
          </>
          ) : null}

          {kind === "codex" ? (
          <div className="space-y-2">
            <Label htmlFor="provider-codex-home">Codex home (optional)</Label>
            <Input
              id="provider-codex-home"
              value={codexHome}
              onChange={(e) => setCodexHome(e.target.value)}
              placeholder="~/.codex"
            />
            <p className="text-xs text-muted-foreground">
              Base <code>CODEX_HOME</code> for codex-runtime agents — its{" "}
              <code>auth.json</code>/<code>config.toml</code> seed each
              session&apos;s isolated home. Leave blank to use{" "}
              <code>~/.codex</code>.
            </p>
          </div>
          ) : null}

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
                    placeholder={
                      kind === "codex" ? "gpt-5-codex" : "claude-opus-4-8"
                    }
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
                    placeholder={kind === "codex" ? "GPT-5 Codex" : "Claude Opus 4.8"}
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
