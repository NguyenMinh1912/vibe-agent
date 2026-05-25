"use client";

import { MoreHorizontal, Pencil, Plug, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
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
import { cn } from "@/lib/utils";
import type { McpServerDTO } from "@/lib/validations/mcp-server-schema";

import { DeleteMcpServerDialog } from "./delete-mcp-server-dialog";
import { McpServerFormDialog } from "./mcp-server-form-dialog";

export function McpServerList({ servers }: { servers: McpServerDTO[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<McpServerDTO | null>(null);
  const [pendingDelete, setPendingDelete] = useState<McpServerDTO | null>(null);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {servers.map((server) => (
          <Card key={server.id} className="group relative h-full">
            <CardHeader>
              <div className="flex items-start gap-2">
                <Plug className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <CardTitle className="truncate text-base">
                  {server.name}
                </CardTitle>
                <div className="ml-auto shrink-0 flex items-center gap-1.5">
                  {!server.enabled ? (
                    <Badge variant="secondary">Disabled</Badge>
                  ) : null}
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={`Actions for ${server.name}`}
                      className={cn(
                        "flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors",
                        "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                      )}
                    >
                      <MoreHorizontal className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setEditing(server)}>
                        <Pencil className="size-3.5" />
                        <span>Edit</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => setPendingDelete(server)}
                        className="text-destructive focus:text-destructive [&_svg]:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Delete</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
              <CardDescription className="pt-1 space-y-1">
                <span className="block font-mono text-xs break-all">
                  {server.url}
                </span>
                <span className="block text-xs text-muted-foreground/80">
                  slug:{" "}
                  <code className="font-mono">{server.slug}</code>
                  {server.hasHeaders ? " · headers set" : " · no headers"}
                </span>
                {server.description ? (
                  <span className="block pt-1 text-xs text-muted-foreground">
                    {server.description}
                  </span>
                ) : null}
              </CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>

      {editing ? (
        <McpServerFormDialog
          key={editing.id}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          server={editing}
        />
      ) : null}

      <DeleteMcpServerDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        serverId={pendingDelete?.id ?? null}
        serverName={pendingDelete?.name}
        onDeleted={() => router.refresh()}
      />
    </>
  );
}
