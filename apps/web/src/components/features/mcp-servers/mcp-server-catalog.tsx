"use client";

import { Check, ExternalLink, Plug } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import type {
  McpCatalogEntryDTO,
  McpServerTemplate,
} from "@/lib/mcp-server-catalog";

import { McpTemplateInstallDialog } from "./mcp-template-install-dialog";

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

export function McpServerCatalog({
  catalog,
}: {
  catalog: McpCatalogEntryDTO[];
}) {
  const [installing, setInstalling] = useState<McpServerTemplate | null>(null);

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
        {catalog.map((entry) => {
          const installed = entry.installed != null;
          return (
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
                {installed ? (
                  <Badge
                    variant="outline"
                    className="gap-1 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                  >
                    <Check className="size-3" />
                    Installed
                  </Badge>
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
          );
        })}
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
