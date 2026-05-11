"use client";

import { Check, Copy } from "lucide-react";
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

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
  hostName,
  token,
  webOrigin,
}: Props) {
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  // Prefer wss/https; the host accepts either since it only swaps the
  // ws/wss prefix internally.
  const inferredOrigin =
    webOrigin ??
    (typeof window !== "undefined" ? window.location.origin : "");

  const snippet = [
    `# In apps/host/.env on the machine you want to register:`,
    `VIBE_WEB_URL=${inferredOrigin}`,
    `VIBE_HOST_KEY=${token}`,
    ``,
    `# Then start the agent:`,
    `pnpm host:dev`,
  ].join("\n");

  async function copy(value: string, kind: "token" | "snippet") {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === "token") {
        setCopiedToken(true);
        setTimeout(() => setCopiedToken(false), 1500);
      } else {
        setCopiedSnippet(true);
        setTimeout(() => setCopiedSnippet(false), 1500);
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

          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              Setup snippet
            </p>
            <div className="relative rounded-md border border-border/60 bg-muted/30">
              <pre className="whitespace-pre-wrap break-all p-3 font-mono text-xs leading-relaxed">
                {snippet}
              </pre>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => copy(snippet, "snippet")}
                aria-label="Copy snippet"
                className="absolute right-1 top-1"
              >
                {copiedSnippet ? (
                  <Check className="size-4" />
                ) : (
                  <Copy className="size-4" />
                )}
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            I&apos;ve saved the key
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
