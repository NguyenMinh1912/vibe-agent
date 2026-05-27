"use client";

import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plug,
  Plus,
  ShieldCheck,
  Trash2,
  Unplug,
  XCircle,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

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
  disconnectMcpServerOAuthRequest,
  getMcpServerRequest,
  revealMcpServerRequest,
  startMcpServerOAuthRequest,
  testMcpServerConnectionRequest,
  updateMcpServerRequest,
} from "@/lib/api-client";
import {
  CreateMcpServerSchema,
  UpdateMcpServerSchema,
  type McpAuthKind,
  type McpServerDTO,
  type UpdateMcpServerInput,
} from "@/lib/validations/mcp-server-schema";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  server?: McpServerDTO;
};

type HeaderRow = { key: string; value: string };

type OAuthPopupMessage = {
  type: "vibe-mcp-oauth";
  status: "success" | "error" | "denied";
  serverId: string | null;
  message: string | null;
};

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

function isOAuthMessage(value: unknown): value is OAuthPopupMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { type?: unknown }).type === "vibe-mcp-oauth"
  );
}

export function McpServerFormDialog({ open, onOpenChange, server }: Props) {
  const router = useRouter();
  const isEdit = Boolean(server);

  const [name, setName] = useState(server?.name ?? "");
  const [slug, setSlug] = useState(server?.slug ?? "");
  const [description, setDescription] = useState(server?.description ?? "");
  const [url, setUrl] = useState(server?.url ?? "");
  const [enabled, setEnabled] = useState(server?.enabled ?? true);
  const [authKind, setAuthKind] = useState<McpAuthKind>(
    server?.authKind ?? "headers",
  );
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

  // OAuth connection state. Mirrors the server-side `mcp_servers.oauth_*`
  // columns surfaced via the DTO; updated locally when the popup
  // round-trip completes so we don't have to refetch the whole list.
  const [oauthConnectedAt, setOauthConnectedAt] = useState<string | null>(
    server?.oauth?.connectedAt ?? null,
  );
  const [oauthSubject, setOauthSubject] = useState<string | null>(
    server?.oauth?.subject ?? null,
  );
  const [oauthHasTokens, setOauthHasTokens] = useState<boolean>(
    server?.oauth?.hasTokens ?? false,
  );
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  // True once the OAuth popup posted a result, so the close-poller can
  // tell a genuine abandon (closed, no message) from a normal finish.
  const oauthSettledRef = useRef(false);
  const oauthPollRef = useRef<number | null>(null);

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
      if (authKind === "oauth") {
        // Test using the saved OAuth tokens via the `id` shortcut; the
        // server will inject the Authorization header from the encrypted
        // bundle. If the server isn't connected yet, this returns ok=false
        // with a helpful message.
        if (!server?.id) {
          setTestResult({
            ok: false,
            error: "Save the server first, then connect via OAuth.",
          });
          return;
        }
        const result = await testMcpServerConnectionRequest({
          id: server.id,
          url: trimmedUrl,
        });
        setTestResult(result);
        return;
      }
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

  // Refetch the server detail every time the dialog opens so the OAuth
  // badge reflects the current connection state. The parent list's
  // cached `server` prop may be stale (e.g. after the OAuth popup
  // completed during a previous open), so we can't trust the initial
  // useState values once the user has closed and reopened the dialog.
  useEffect(() => {
    if (!open || !server?.id) return;
    const serverId = server.id;
    let cancelled = false;
    (async () => {
      try {
        const refreshed = await getMcpServerRequest(serverId);
        if (cancelled) return;
        setOauthConnectedAt(refreshed.oauth?.connectedAt ?? null);
        setOauthSubject(refreshed.oauth?.subject ?? null);
        setOauthHasTokens(refreshed.oauth?.hasTokens ?? false);
      } catch {
        // Keep the prop-derived state on failure; not worth surfacing
        // an error just for a status refresh.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, server?.id]);

  // OAuth popup messaging: opener listens for a single success/error
  // notification from the callback page, then refetches the server row
  // so the "Connected as …" badge reflects the new tokens without a
  // hard reload.
  useEffect(() => {
    if (!open || !server?.id) return;
    const serverId = server.id;
    const onMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!isOAuthMessage(event.data)) return;
      if (event.data.serverId !== serverId) return;
      oauthSettledRef.current = true;
      if (oauthPollRef.current !== null) {
        window.clearInterval(oauthPollRef.current);
        oauthPollRef.current = null;
      }
      setOauthBusy(false);
      if (event.data.status === "success") {
        setOauthError(null);
        try {
          const refreshed = await getMcpServerRequest(serverId);
          setOauthConnectedAt(refreshed.oauth?.connectedAt ?? null);
          setOauthSubject(refreshed.oauth?.subject ?? null);
          setOauthHasTokens(refreshed.oauth?.hasTokens ?? false);
        } catch {
          // Fall back to a router refresh — the next dialog open will
          // pick up the new state.
          router.refresh();
        }
      } else if (event.data.status === "denied") {
        setOauthError("Authorization was cancelled.");
      } else {
        setOauthError(event.data.message ?? "OAuth connection failed.");
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      if (oauthPollRef.current !== null) {
        window.clearInterval(oauthPollRef.current);
        oauthPollRef.current = null;
      }
    };
  }, [open, router, server?.id]);

  async function handleConnectOAuth() {
    if (!server?.id) {
      setOauthError("Save the server first, then connect via OAuth.");
      return;
    }
    setOauthError(null);
    setOauthBusy(true);
    oauthSettledRef.current = false;
    try {
      // Open the popup synchronously so the browser treats it as a
      // user gesture; once the auth URL comes back from the server we
      // navigate the same window to it.
      const popup = window.open(
        "about:blank",
        "vibe-mcp-oauth",
        "width=560,height=720,menubar=no,toolbar=no",
      );
      popupRef.current = popup;
      const { authorizationUrl } = await startMcpServerOAuthRequest(server.id, {
        returnTo: window.location.pathname + window.location.search,
      });
      if (popup) {
        popup.location.href = authorizationUrl;
        // Closing the popup without authorizing posts no message, so
        // poll the handle to release the busy state in that case.
        if (oauthPollRef.current !== null) {
          window.clearInterval(oauthPollRef.current);
        }
        oauthPollRef.current = window.setInterval(() => {
          if (oauthSettledRef.current) return;
          if (popupRef.current && popupRef.current.closed) {
            oauthSettledRef.current = true;
            if (oauthPollRef.current !== null) {
              window.clearInterval(oauthPollRef.current);
              oauthPollRef.current = null;
            }
            setOauthBusy(false);
            setOauthError(
              "Authorization window closed before you finished connecting.",
            );
          }
        }, 500);
      } else {
        // Popup blocked — fall back to a full-page navigation. We lose
        // the in-progress form values, but the connection still works.
        window.location.href = authorizationUrl;
      }
    } catch (err) {
      setOauthBusy(false);
      setOauthError(
        err instanceof ApiClientError ? err.message : "Failed to start OAuth",
      );
      if (popupRef.current && !popupRef.current.closed) {
        popupRef.current.close();
      }
    }
  }

  async function handleDisconnectOAuth() {
    if (!server?.id) return;
    setOauthError(null);
    setOauthBusy(true);
    try {
      await disconnectMcpServerOAuthRequest(server.id);
      setOauthConnectedAt(null);
      setOauthSubject(null);
      setOauthHasTokens(false);
    } catch (err) {
      setOauthError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to disconnect",
      );
    } finally {
      setOauthBusy(false);
    }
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
        if (authKind !== server.authKind) patch.authKind = authKind;
        if (authKind === "headers" && headersDirty) {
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
          authKind,
          headers:
            authKind === "headers" && Object.keys(headersMap).length > 0
              ? headersMap
              : undefined,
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

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Authentication</legend>
            <div
              className="grid grid-cols-2 gap-2"
              role="radiogroup"
              aria-label="Authentication method"
            >
              <button
                type="button"
                role="radio"
                aria-checked={authKind === "headers"}
                onClick={() => {
                  setAuthKind("headers");
                  setTestResult(null);
                }}
                className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition ${
                  authKind === "headers"
                    ? "border-primary bg-primary/5"
                    : "border-input hover:bg-accent"
                }`}
              >
                <KeyRound className="size-4" />
                API key / headers
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={authKind === "oauth"}
                onClick={() => {
                  setAuthKind("oauth");
                  setTestResult(null);
                }}
                className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition ${
                  authKind === "oauth"
                    ? "border-primary bg-primary/5"
                    : "border-input hover:bg-accent"
                }`}
              >
                <ShieldCheck className="size-4" />
                OAuth
              </button>
            </div>
          </fieldset>

          {authKind === "headers" ? (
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
          ) : (
            <div className="space-y-2 rounded-md border border-input p-3">
              {oauthHasTokens ? (
                <>
                  <div className="flex items-start gap-2 text-sm">
                    <CheckCircle2 className="size-4 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <div className="flex-1">
                      <p className="font-medium">
                        Connected
                        {oauthSubject ? ` as ${oauthSubject}` : ""}
                      </p>
                      {oauthConnectedAt ? (
                        <p className="text-xs text-muted-foreground">
                          Last connected{" "}
                          {new Date(oauthConnectedAt).toLocaleString()}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleConnectOAuth}
                      disabled={oauthBusy}
                    >
                      {oauthBusy ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="size-3.5" />
                      )}
                      Reconnect
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleDisconnectOAuth}
                      disabled={oauthBusy}
                    >
                      <Unplug className="size-3.5" />
                      Disconnect
                    </Button>
                  </div>
                </>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm">
                    Connect via OAuth to let this MCP server authenticate you
                    in a browser tab. No header secret needed.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleConnectOAuth}
                    disabled={oauthBusy || !isEdit}
                    title={
                      !isEdit
                        ? "Save the server first, then connect via OAuth."
                        : undefined
                    }
                  >
                    {oauthBusy ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="size-3.5" />
                    )}
                    Connect via OAuth
                  </Button>
                  {!isEdit ? (
                    <p className="text-xs text-muted-foreground">
                      Save the server first to enable the OAuth connect flow.
                    </p>
                  ) : null}
                </div>
              )}
              {oauthError ? (
                <p
                  className="flex items-start gap-2 text-sm text-destructive"
                  role="alert"
                >
                  <XCircle className="size-4 mt-0.5 shrink-0" />
                  <span>{oauthError}</span>
                </p>
              ) : null}
            </div>
          )}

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
              disabled={
                submitting ||
                testing ||
                !url.trim() ||
                (authKind === "oauth" && (!isEdit || !oauthHasTokens))
              }
              title={
                authKind === "oauth" && !oauthHasTokens
                  ? "Connect via OAuth first."
                  : undefined
              }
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
