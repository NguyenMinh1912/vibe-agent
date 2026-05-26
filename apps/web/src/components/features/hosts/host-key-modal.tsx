"use client";

import { Check, Copy, ServerCog } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";

import { InstallWizard } from "./install-wizard";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hostId: string;
  hostName: string;
  token: string;
  webOrigin?: string;
};

/**
 * One-time display of a freshly-minted host API key. The plaintext only
 * ever crosses the network in this single response — once the user
 * dismisses the dialog the key is gone forever and they have to rotate
 * to issue a new one.
 */
export function HostKeyModal({
  open,
  onOpenChange,
  hostId,
  hostName,
  token,
  webOrigin,
}: Props) {
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedDocker, setCopiedDocker] = useState(false);
  const [copiedPnpm, setCopiedPnpm] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);

  // Prefer wss/https; the host accepts either since it only swaps the
  // ws/wss prefix internally.
  const inferredOrigin =
    webOrigin ??
    (typeof window !== "undefined" ? window.location.origin : "");

  const dockerSnippet = [
    `docker run -d \\`,
    `  --name vibe-host \\`,
    `  -e VIBE_WEB_URL=${inferredOrigin} \\`,
    `  -e VIBE_HOST_KEY=${token} \\`,
    `  -v vibe-host-data:/data \\`,
    `  -v /path/to/your/repos:/workspace \\`,
    `  -v $HOME/.claude:/home/node/.claude \\`,
    `  --restart unless-stopped \\`,
    `  vibe-agent:host`,
  ].join("\n");

  const pnpmSnippet = [
    `# In apps/host/.env on the machine you want to register:`,
    `VIBE_WEB_URL=${inferredOrigin}`,
    `VIBE_HOST_KEY=${token}`,
    ``,
    `# Then start the agent:`,
    `pnpm host:dev`,
  ].join("\n");

  async function copy(value: string, kind: "token" | "docker" | "pnpm") {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === "token") {
        setCopiedToken(true);
        setTimeout(() => setCopiedToken(false), 1500);
      } else if (kind === "docker") {
        setCopiedDocker(true);
        setTimeout(() => setCopiedDocker(false), 1500);
      } else {
        setCopiedPnpm(true);
        setTimeout(() => setCopiedPnpm(false), 1500);
      }
    } catch {
      // Clipboard API can fail in non-secure contexts; user can select
      // the text manually so we just no-op rather than surfacing an
      // error here.
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Host key for {hostName}</DialogTitle>
          <DialogDescription>
            This key is shown <strong>once</strong>. Copy it now — you
            won&apos;t be able to see it again. Rotate the key from the host
            page if you lose it.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              API key
            </p>
            <div className="flex items-center gap-2 rounded-md border border-border/60 bg-muted/30 p-2">
              <code className="flex-1 break-all font-mono text-xs">
                {token}
              </code>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => copy(token, "token")}
                aria-label="Copy key"
              >
                {copiedToken ? (
                  <Check className="size-4" />
                ) : (
                  <Copy className="size-4" />
                )}
              </Button>
            </div>
          </div>

          <Tabs defaultValue="docker">
            <TabsList>
              <TabsTrigger value="docker">Docker</TabsTrigger>
              <TabsTrigger value="pnpm">Local dev (pnpm)</TabsTrigger>
            </TabsList>

            <TabsContent value="docker" className="mt-2 space-y-2">
              <p className="text-xs text-muted-foreground">
                Build the image once from the repo root, then start the
                container:
              </p>

              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">
                  1. Build image
                </p>
                <div className="rounded-md border border-border/60 bg-muted/30">
                  <pre className="whitespace-pre-wrap break-all p-3 font-mono text-xs leading-relaxed">
                    docker build -f apps/host/Dockerfile -t vibe-agent:host .
                  </pre>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">
                  2. Start container
                </p>
                <div className="relative rounded-md border border-border/60 bg-muted/30">
                  <pre className="whitespace-pre-wrap break-all p-3 font-mono text-xs leading-relaxed">
                    {dockerSnippet}
                  </pre>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => copy(dockerSnippet, "docker")}
                    aria-label="Copy Docker command"
                    className="absolute right-1 top-1"
                  >
                    {copiedDocker ? (
                      <Check className="size-4" />
                    ) : (
                      <Copy className="size-4" />
                    )}
                  </Button>
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                Replace{" "}
                <code className="font-mono">/path/to/your/repos</code> with
                the parent directory of the git repositories this host will
                operate on.
              </p>
            </TabsContent>

            <TabsContent value="pnpm" className="mt-2 space-y-1">
              <div className="relative rounded-md border border-border/60 bg-muted/30">
                <pre className="whitespace-pre-wrap break-all p-3 font-mono text-xs leading-relaxed">
                  {pnpmSnippet}
                </pre>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => copy(pnpmSnippet, "pnpm")}
                  aria-label="Copy snippet"
                  className="absolute right-1 top-1"
                >
                  {copiedPnpm ? (
                    <Check className="size-4" />
                  ) : (
                    <Copy className="size-4" />
                  )}
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </div>

        <DialogFooter className="flex-row justify-between sm:justify-between">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setWizardOpen(true)}
          >
            <ServerCog className="size-4" />
            Install on this server
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            I&apos;ve saved the key
          </Button>
        </DialogFooter>
      </DialogContent>
      {wizardOpen ? (
        <InstallWizard
          open
          onOpenChange={setWizardOpen}
          hostId={hostId}
          hostName={hostName}
          hostKey={token}
        />
      ) : null}
    </Dialog>
  );
}
