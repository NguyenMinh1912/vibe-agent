"use client";

import { Cpu, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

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
import type { AiProviderDTO } from "@/lib/validations/ai-provider-schema";
import { cn } from "@/lib/utils";

import { DeleteProviderDialog } from "./delete-provider-dialog";
import { ProviderFormDialog } from "./provider-form-dialog";

const tokenFormat = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function ProviderList({ providers }: { providers: AiProviderDTO[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<AiProviderDTO | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AiProviderDTO | null>(
    null,
  );

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {providers.map((provider) => (
          <Card key={provider.id} className="group relative h-full">
            <button
              type="button"
              onClick={() => router.push(`/ai-providers/${provider.id}`)}
              aria-label={`Open ${provider.name} details`}
              className="absolute inset-0 z-0 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <CardHeader className="relative z-10 pointer-events-none">
              <div className="flex items-start gap-2">
                <Cpu className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <CardTitle className="truncate text-base">
                  {provider.name}
                </CardTitle>
                <span className="shrink-0 rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {provider.kind === "codex" ? "Codex" : "Claude"}
                </span>
                <div className="ml-auto shrink-0 pointer-events-auto">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={`Actions for ${provider.name}`}
                      className={cn(
                        "flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors",
                        "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                      )}
                    >
                      <MoreHorizontal className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setEditing(provider)}>
                        <Pencil className="size-3.5" />
                        <span>Edit</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => setPendingDelete(provider)}
                        className="text-destructive focus:text-destructive [&_svg]:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Delete</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
              <CardDescription className="pt-1 text-xs space-y-0.5">
                {provider.baseUrl ? (
                  <span className="font-mono break-all block">
                    {provider.baseUrl}
                  </span>
                ) : null}
                <span className="font-mono break-all block text-muted-foreground/70">
                  {provider.kind === "codex"
                    ? (provider.codexHome ?? "Default codex home")
                    : (provider.claudeConfigDir ?? "Default config")}
                </span>
              </CardDescription>
              <div className="flex flex-wrap gap-1.5 pt-2">
                {provider.models.map((m) => (
                  <span
                    key={m.id}
                    className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-xs"
                    title={`${m.name} · ${m.contextWindow.toLocaleString()} tokens`}
                  >
                    {m.displayName}{" "}
                    <span className="text-muted-foreground">
                      · {tokenFormat.format(m.contextWindow)} ctx
                    </span>
                  </span>
                ))}
                {provider.models.length === 0 ? (
                  <span className="text-xs italic text-muted-foreground">
                    No models — edit to add
                  </span>
                ) : null}
              </div>
            </CardHeader>
          </Card>
        ))}
      </div>

      {editing ? (
        <ProviderFormDialog
          key={editing.id}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          provider={editing}
        />
      ) : null}

      <DeleteProviderDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        providerId={pendingDelete?.id ?? null}
        providerName={pendingDelete?.name}
        onDeleted={() => router.refresh()}
      />
    </>
  );
}
