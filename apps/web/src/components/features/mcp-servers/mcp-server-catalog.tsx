"use client";

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Plug,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui";
import {
  ApiClientError,
  startMcpServerOAuthRequest,
  testMcpServerConnectionRequest,
} from "@/lib/api-client";
import type { McpCatalogEntryDTO } from "@/lib/mcp-server-catalog";

import { DeleteMcpServerDialog } from "./delete-mcp-server-dialog";
import { McpTemplateInstallDialog } from "./mcp-template-install-dialog";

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

function TemplateLogo({ entry }: { entry: McpCatalogEntryDTO }) {
  if (entry.logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={entry.logoUrl}
        alt=""
        className="size-6 shrink-0 rounded-sm object-contain"
      />
    );
  }
  return (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground">
      <Plug className="size-3.5" />
    </span>
  );
}

type TestState =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "ok"; toolCount: number; latencyMs: number }
  | { kind: "error"; message: string };

function CatalogCardActions({ entry }: { entry: McpCatalogEntryDTO }) {
  const router = useRouter();
  const installed = entry.installed;
  const [test, setTest] = useState<TestState>({ kind: "idle" });
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const settledRef = useRef(false);
  const pollRef = useRef<number | null>(null);

  const serverId = installed?.serverId ?? null;
  const needsConnection =
    installed != null &&
    installed.authKind === "oauth" &&
    !installed.connected;

  // Listen for the OAuth callback and watch the popup handle so closing
  // it without authorizing releases the connecting state.
  useEffect(() => {
    if (!connecting || !serverId) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!isOAuthMessage(event.data)) return;
      if (event.data.serverId !== serverId) return;
      settledRef.current = true;
      setConnecting(false);
      if (event.data.status === "success") {
        router.refresh();
      } else if (event.data.status === "denied") {
        setConnectError("Authorization was cancelled.");
      } else {
        setConnectError(event.data.message ?? "OAuth connection failed.");
      }
    };
    window.addEventListener("message", onMessage);
    pollRef.current = window.setInterval(() => {
      if (settledRef.current) return;
      if (popupRef.current && popupRef.current.closed) {
        settledRef.current = true;
        setConnecting(false);
        setConnectError(
          "Authorization window closed before you finished connecting.",
        );
      }
    }, 500);
    return () => {
      window.removeEventListener("message", onMessage);
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [connecting, serverId, router]);

  async function handleTest() {
    if (!serverId) return;
    setTest({ kind: "testing" });
    try {
      const result = await testMcpServerConnectionRequest({
        id: serverId,
        url: entry.url,
      });
      if (result.ok) {
        setTest({
          kind: "ok",
          toolCount: result.toolCount,
          latencyMs: result.latencyMs,
        });
      } else {
        setTest({ kind: "error", message: result.error });
      }
    } catch (err) {
      setTest({
        kind: "error",
        message: err instanceof ApiClientError ? err.message : "Test failed",
      });
    }
  }

  async function handleConnect() {
    if (!serverId) return;
    setConnectError(null);
    setConnecting(true);
    settledRef.current = false;
    const popup = window.open(
      "about:blank",
      "vibe-mcp-oauth",
      "width=560,height=720,menubar=no,toolbar=no",
    );
    popupRef.current = popup;
    try {
      const { authorizationUrl } = await startMcpServerOAuthRequest(serverId, {
        returnTo: window.location.pathname + window.location.search,
      });
      if (popup) {
        popup.location.href = authorizationUrl;
      } else {
        window.location.href = authorizationUrl;
      }
    } catch (err) {
      settledRef.current = true;
      popup?.close();
      setConnecting(false);
      setConnectError(
        err instanceof ApiClientError ? err.message : "Failed to start OAuth",
      );
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        {needsConnection ? (
          <Badge
            variant="outline"
            className="gap-1 border-amber-500/40 text-amber-600 dark:text-amber-400"
          >
            <AlertTriangle className="size-3" />
            Needs connection
          </Badge>
        ) : (
          <Badge
            variant="outline"
            className="gap-1 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
          >
            <Check className="size-3" />
            Installed
          </Badge>
        )}

        {needsConnection ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleConnect}
            disabled={connecting}
          >
            {connecting ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="size-3.5" />
            )}
            Connect
          </Button>
        ) : null}

        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Actions for ${entry.name}`}
            className="ml-auto flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => void handleTest()}
              disabled={test.kind === "testing" || needsConnection}
            >
              <Plug className="size-3.5" />
              <span>Test connection</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => setPendingDelete(true)}
              className="text-destructive focus:text-destructive [&_svg]:text-destructive"
            >
              <Trash2 className="size-3.5" />
              <span>Uninstall</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {test.kind === "testing" ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3 animate-spin" />
          Testing connection…
        </p>
      ) : test.kind === "ok" ? (
        <p className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-3" />
          {test.toolCount} tool{test.toolCount === 1 ? "" : "s"} ({test.latencyMs}{" "}
          ms)
        </p>
      ) : test.kind === "error" ? (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <XCircle className="size-3 mt-0.5 shrink-0" />
          <span>{test.message}</span>
        </p>
      ) : null}

      {connectError ? (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <XCircle className="size-3 mt-0.5 shrink-0" />
          <span>{connectError}</span>
        </p>
      ) : null}

      <DeleteMcpServerDialog
        open={pendingDelete}
        onOpenChange={setPendingDelete}
        serverId={serverId}
        serverName={entry.name}
        onDeleted={() => router.refresh()}
      />
    </div>
  );
}

export function McpServerCatalog({
  catalog,
}: {
  catalog: McpCatalogEntryDTO[];
}) {
  const [installing, setInstalling] = useState<McpCatalogEntryDTO | null>(null);

  if (catalog.length === 0) return null;

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold tracking-tight">
          Popular templates
        </h2>
        <p className="text-xs text-muted-foreground">
          One-click install for popular MCP servers. Pick API key or OAuth and
          we&apos;ll wire up the rest.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {catalog.map((entry) => (
          <Card key={entry.id} className="flex h-full flex-col">
            <CardHeader className="flex-1">
              <div className="flex items-start gap-2">
                <TemplateLogo entry={entry} />
                <CardTitle className="truncate text-base">
                  {entry.name}
                </CardTitle>
                <a
                  href={entry.homepageUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  aria-label={`${entry.name} homepage`}
                  className="ml-auto shrink-0 text-muted-foreground hover:text-foreground"
                >
                  <ExternalLink className="size-3.5" />
                </a>
              </div>
              <CardDescription className="space-y-2 pt-1">
                <span className="block text-xs text-muted-foreground">
                  {entry.description}
                </span>
                <span className="flex items-center gap-1.5">
                  <Badge variant="secondary" className="capitalize">
                    {entry.category}
                  </Badge>
                </span>
              </CardDescription>
            </CardHeader>
            <div className="px-6 pb-4">
              {entry.installed != null ? (
                <CatalogCardActions entry={entry} />
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setInstalling(entry)}
                >
                  Install
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>

      {installing ? (
        <McpTemplateInstallDialog
          key={installing.id}
          template={installing}
          open
          onOpenChange={(open) => {
            if (!open) setInstalling(null);
          }}
        />
      ) : null}
    </section>
  );
}
