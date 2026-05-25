"use client";

import { CheckCircle2, Eye, EyeOff, Plug, Plus, Trash2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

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
  createMcpServerRequest,
  revealMcpServerRequest,
  testMcpServerConnectionRequest,
  updateMcpServerRequest,
} from "@/lib/api-client";
import {
  CreateMcpServerSchema,
  UpdateMcpServerSchema,
  type McpServerDTO,
  type UpdateMcpServerInput,
} from "@/lib/validations/mcp-server-schema";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  server?: McpServerDTO;
};

type HeaderRow = { key: string; value: string };

function emptyHeaderRow(): HeaderRow {
  return { key: "", value: "" };
}

function headersToRows(headers: Record<string, string>): HeaderRow[] {
  const entries = Object.entries(headers);
  if (entries.length === 0) return [emptyHeaderRow()];
  return entries.map(([key, value]) => ({ key, value }));
}

function rowsToHeaders(rows: HeaderRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) continue;
    out[key] = row.value;
  }
  return out;
}

export function McpServerFormDialog({ open, onOpenChange, server }: Props) {
  const router = useRouter();
  const isEdit = Boolean(server);

  const [name, setName] = useState(server?.name ?? "");
  const [slug, setSlug] = useState(server?.slug ?? "");
  const [description, setDescription] = useState(server?.description ?? "");
  const [url, setUrl] = useState(server?.url ?? "");
  const [enabled, setEnabled] = useState(server?.enabled ?? true);
  const [headers, setHeaders] = useState<HeaderRow[]>([emptyHeaderRow()]);
  const [headersDirty, setHeadersDirty] = useState(!isEdit);
  const [showValues, setShowValues] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loadingHeaders, setLoadingHeaders] = useState(isEdit && Boolean(server?.hasHeaders));
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    | { ok: true; toolCount: number; latencyMs: number }
    | { ok: false; error: string }
    | null
  >(null);

  // Lazy-fetch decrypted headers when editing a server that has any.
  // We do this on dialog open so the standard list response stays clean.
  useEffect(() => {
    if (!isEdit || !server?.hasHeaders) return;
    let cancelled = false;
    (async () => {
      try {
        const revealed = await revealMcpServerRequest(server.id);
        if (cancelled) return;
        setHeaders(headersToRows(revealed.headers));
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiClientError
              ? err.message
              : "Failed to load headers",
          );
        }
      } finally {
        if (!cancelled) setLoadingHeaders(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isEdit, server?.id, server?.hasHeaders]);

  function updateRow(i: number, patch: Partial<HeaderRow>) {
    setHeadersDirty(true);
    setTestResult(null);
    setHeaders((prev) =>
      prev.map((row, idx) => (idx === i ? { ...row, ...patch } : row)),
    );
  }

  function addRow() {
    setHeadersDirty(true);
    setTestResult(null);
    setHeaders((prev) => [...prev, emptyHeaderRow()]);
  }

  function removeRow(i: number) {
    setHeadersDirty(true);
    setTestResult(null);
    setHeaders((prev) =>
      prev.length === 1 ? [emptyHeaderRow()] : prev.filter((_, idx) => idx !== i),
    );
  }

  async function handleTestConnection() {
    setError(null);
    setTestResult(null);
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setTestResult({ ok: false, error: "URL is required" });
      return;
    }
    setTesting(true);
    try {
      const headersMap = rowsToHeaders(headers);
      const result = await testMcpServerConnectionRequest({
        url: trimmedUrl,
        headers:
          Object.keys(headersMap).length > 0 ? headersMap : undefined,
      });
      setTestResult(result);
    } catch (err) {
      setTestResult({
        ok: false,
        error:
          err instanceof ApiClientError ? err.message : "Test failed",
      });
    } finally {
      setTesting(false);
    }
  }

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    onOpenChange(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const headersMap = rowsToHeaders(headers);
    const descriptionValue = description.trim().length > 0 ? description.trim() : null;

    try {
      if (isEdit && server) {
        const patch: UpdateMcpServerInput = {};
        if (name !== server.name) patch.name = name;
        if ((descriptionValue ?? null) !== (server.description ?? null)) {
          patch.description = descriptionValue;
        }
        if (url !== server.url) patch.url = url;
        if (enabled !== server.enabled) patch.enabled = enabled;
        if (headersDirty) {
          patch.headers =
            Object.keys(headersMap).length > 0 ? headersMap : null;
        }
        if (Object.keys(patch).length === 0) {
          onOpenChange(false);
          return;
        }
        const parsed = UpdateMcpServerSchema.safeParse(patch);
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? "Invalid input");
          setSubmitting(false);
          return;
        }
        await updateMcpServerRequest(server.id, parsed.data);
      } else {
        const parsed = CreateMcpServerSchema.safeParse({
          name,
          slug,
          description: descriptionValue,
          url,
          enabled,
          headers:
            Object.keys(headersMap).length > 0 ? headersMap : undefined,
        });
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? "Invalid input");
          setSubmitting(false);
          return;
        }
        await createMcpServerRequest(parsed.data);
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
            {isEdit ? "Edit MCP server" : "Add MCP server"}
          </DialogTitle>
          <DialogDescription>
            HTTP transport only. Tools from this server are exposed to
            allowed agents prefixed with the slug
            (<code className="font-mono">{`<slug>__<tool>`}</code>).
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="mcp-name">Name</Label>
              <Input
                id="mcp-name"
                autoFocus
                placeholder="Linear"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={100}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="mcp-slug">Slug</Label>
              <Input
                id="mcp-slug"
                placeholder="linear"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                required
                disabled={isEdit}
                spellCheck={false}
                autoComplete="off"
                pattern="^[a-z][a-z0-9-]{1,32}$"
                maxLength={33}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="mcp-url">URL</Label>
            <Input
              id="mcp-url"
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setTestResult(null);
              }}
              required
              spellCheck={false}
              autoComplete="off"
              placeholder="https://mcp.example.com/sse"
              maxLength={500}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="mcp-description">Description (optional)</Label>
            <Textarea
              id="mcp-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder="Short note about what this server provides"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Headers</Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={addRow}
              >
                <Plus className="size-3.5" />
                Add header
              </Button>
            </div>
            {loadingHeaders ? (
              <p className="text-xs text-muted-foreground">
                Loading headers…
              </p>
            ) : (
              <div className="space-y-2">
                {headers.map((row, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[1fr_1fr_auto_auto] gap-2 items-center"
                  >
                    <Input
                      aria-label={`Header key ${i + 1}`}
                      placeholder="Authorization"
                      value={row.key}
                      onChange={(e) => updateRow(i, { key: e.target.value })}
                      maxLength={64}
                      spellCheck={false}
                      autoComplete="off"
                    />
                    <Input
                      aria-label={`Header value ${i + 1}`}
                      type={showValues ? "text" : "password"}
                      placeholder="Bearer …"
                      value={row.value}
                      onChange={(e) => updateRow(i, { value: e.target.value })}
                      maxLength={2000}
                      spellCheck={false}
                      autoComplete="off"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={showValues ? "Hide values" : "Show values"}
                      onClick={() => setShowValues((v) => !v)}
                    >
                      {showValues ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <Eye className="size-3.5" />
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove header ${i + 1}`}
                      onClick={() => removeRow(i)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Encrypted at rest. Set MCP_SECRET_KEY in the environment
              before saving headers.
            </p>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span>Enabled</span>
            <span className="text-muted-foreground">
              — agents see this server&apos;s tools when enabled.
            </span>
          </label>

          {testResult ? (
            testResult.ok ? (
              <p
                className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400"
                role="status"
              >
                <CheckCircle2 className="size-4" />
                Connected — {testResult.toolCount} tool
                {testResult.toolCount === 1 ? "" : "s"} available
                {" "}
                <span className="text-muted-foreground">
                  ({testResult.latencyMs} ms)
                </span>
              </p>
            ) : (
              <p
                className="flex items-start gap-2 text-sm text-destructive"
                role="alert"
              >
                <XCircle className="size-4 mt-0.5 shrink-0" />
                <span>{testResult.error}</span>
              </p>
            )
          ) : null}

          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter className="sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={handleTestConnection}
              disabled={submitting || testing || !url.trim()}
            >
              <Plug className="size-3.5" />
              {testing ? "Testing…" : "Test connection"}
            </Button>
            <div className="flex gap-2">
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
                    : "Adding…"
                  : isEdit
                    ? "Save changes"
                    : "Add server"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
