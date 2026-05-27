"use client";

import {
  KeyRound,
  Loader2,
  ShieldCheck,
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
import {
  ApiClientError,
  installMcpServerRequest,
} from "@/lib/api-client";
import {
  findTemplateAuthOption,
  type ApiKeyFieldSpec,
  type McpServerTemplate,
} from "@/lib/mcp-server-catalog";
import type { McpAuthKind } from "@/lib/validations/mcp-server-schema";

type Props = {
  template: McpServerTemplate;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type OAuthPopupMessage = {
  type: "vibe-mcp-oauth";
  status: "success" | "error" | "denied";
  serverId: string | null;
  message: string | null;
};

function isOAuthMessage(value: unknown): value is OAuthPopupMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { type?: unknown }).type === "vibe-mcp-oauth"
  );
}

function defaultAuthKind(template: McpServerTemplate): McpAuthKind {
  return (template.authOptions[0]?.kind ?? "headers") as McpAuthKind;
}

export function McpTemplateInstallDialog({
  template,
  open,
  onOpenChange,
}: Props) {
  const router = useRouter();

  const hasOAuth = Boolean(findTemplateAuthOption(template, "oauth"));
  const headersOption = findTemplateAuthOption(template, "headers");
  const headerFields: readonly ApiKeyFieldSpec[] =
    headersOption?.kind === "headers" ? headersOption.fields : [];

  const [authKind, setAuthKind] = useState<McpAuthKind>(
    defaultAuthKind(template),
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Id of the row created by the OAuth install round-trip, so the
  // postMessage listener can match the callback to this install.
  const [pendingOAuthServerId, setPendingOAuthServerId] = useState<
    string | null
  >(null);
  const popupRef = useRef<Window | null>(null);

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    onOpenChange(next);
  }

  // Listen for the OAuth callback once an install has created a row and
  // we're waiting on the popup to finish the token exchange. Also poll
  // the popup handle so that closing it without authorizing settles the
  // dialog instead of leaving it stuck on "Connecting…".
  useEffect(() => {
    if (!pendingOAuthServerId) return;
    let settled = false;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!isOAuthMessage(event.data)) return;
      if (event.data.serverId !== pendingOAuthServerId) return;
      settled = true;
      setSubmitting(false);
      setPendingOAuthServerId(null);
      if (event.data.status === "success") {
        router.refresh();
        onOpenChange(false);
      } else if (event.data.status === "denied") {
        setError("Authorization was cancelled. The server was added but is not connected yet.");
        router.refresh();
      } else {
        setError(event.data.message ?? "OAuth connection failed.");
        router.refresh();
      }
    };
    window.addEventListener("message", onMessage);

    // The callback page posts its result a beat before it calls
    // window.close(), so a settled flow trips `closed` too — guard with
    // `settled` so only a genuine abandon (closed, no message) surfaces.
    const poll = window.setInterval(() => {
      if (settled) return;
      if (popupRef.current && popupRef.current.closed) {
        settled = true;
        setSubmitting(false);
        setPendingOAuthServerId(null);
        setError(
          "Authorization window closed before you finished connecting. " +
            `${template.name} was added but isn't connected — connect or remove it below.`,
        );
        router.refresh();
      }
    }, 500);

    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(poll);
    };
  }, [pendingOAuthServerId, router, onOpenChange, template.name]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    if (authKind === "oauth") {
      // Open the popup synchronously so the browser treats it as a user
      // gesture; we point it at the auth URL once the install responds.
      const popup = window.open(
        "about:blank",
        "vibe-mcp-oauth",
        "width=560,height=720,menubar=no,toolbar=no",
      );
      popupRef.current = popup;
      try {
        const result = await installMcpServerRequest({
          templateId: template.id,
          authKind: "oauth",
          returnTo: window.location.pathname + window.location.search,
        });
        const authorizationUrl = result.oauthStart?.authorizationUrl;
        if (!authorizationUrl) {
          popup?.close();
          setSubmitting(false);
          setError("Server did not return an authorization URL.");
          return;
        }
        // Keep the dialog in its submitting state and wait for the popup
        // to post back success/failure.
        setPendingOAuthServerId(result.server.id);
        if (popup) {
          popup.location.href = authorizationUrl;
        } else {
          // Popup blocked — fall back to a full-page navigation.
          window.location.assign(authorizationUrl);
        }
      } catch (err) {
        popupRef.current?.close();
        setSubmitting(false);
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to start install",
        );
      }
      return;
    }

    // Headers path.
    const apiKey: Record<string, string> = {};
    for (const field of headerFields) {
      const raw = (values[field.id] ?? "").trim();
      if (!raw) {
        setSubmitting(false);
        setError(`${field.label} is required`);
        return;
      }
      apiKey[field.id] = raw;
    }
    try {
      await installMcpServerRequest({
        templateId: template.id,
        authKind: "headers",
        apiKey,
      });
      router.refresh();
      onOpenChange(false);
    } catch (err) {
      setSubmitting(false);
      setError(
        err instanceof ApiClientError ? err.message : "Failed to install",
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Install {template.name}</DialogTitle>
          <DialogDescription>{template.description}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          {hasOAuth && headerFields.length > 0 ? (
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
                    setError(null);
                  }}
                  className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition ${
                    authKind === "headers"
                      ? "border-primary bg-primary/5"
                      : "border-input hover:bg-accent"
                  }`}
                >
                  <KeyRound className="size-4" />
                  API key
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={authKind === "oauth"}
                  onClick={() => {
                    setAuthKind("oauth");
                    setError(null);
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
          ) : null}

          {authKind === "headers" ? (
            <div className="space-y-3">
              {headerFields.map((field) => (
                <div key={field.id} className="space-y-1.5">
                  <Label htmlFor={`tpl-${field.id}`}>{field.label}</Label>
                  <Input
                    id={`tpl-${field.id}`}
                    type={field.secret === false ? "text" : "password"}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={field.placeholder}
                    value={values[field.id] ?? ""}
                    onChange={(e) =>
                      setValues((prev) => ({
                        ...prev,
                        [field.id]: e.target.value,
                      }))
                    }
                    maxLength={2000}
                  />
                  {field.helpText ? (
                    <p className="text-xs text-muted-foreground">
                      {field.helpText}
                      {template.docsUrl ? (
                        <>
                          {" "}
                          <a
                            href={template.docsUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="underline underline-offset-2"
                          >
                            Docs
                          </a>
                        </>
                      ) : null}
                    </p>
                  ) : null}
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                Stored encrypted at rest. Tools are exposed to agents prefixed
                with <code className="font-mono">{template.slug}__</code>.
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              A browser tab will open so you can authorize{" "}
              {template.name} with OAuth. No secret to paste — tokens are stored
              encrypted.
            </p>
          )}

          {error ? (
            <p
              className="flex items-start gap-2 text-sm text-destructive"
              role="alert"
            >
              <XCircle className="size-4 mt-0.5 shrink-0" />
              <span>{error}</span>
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
              {submitting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  {authKind === "oauth" ? "Connecting…" : "Installing…"}
                </>
              ) : (
                "Install"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
