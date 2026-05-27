import { McpServerCatalog } from "@/components/features/mcp-servers/mcp-server-catalog";
import { McpServerList } from "@/components/features/mcp-servers/mcp-server-list";
import { NewMcpServerButton } from "@/components/features/mcp-servers/new-mcp-server-button";
import { getCurrentUser } from "@/server/auth";
import { listMcpServerCatalog, listMcpServers } from "@/server/mcp-servers";

export default async function McpServersPage() {
  const user = await getCurrentUser();
  const [{ items, total }, catalog] = await Promise.all([
    listMcpServers({ page: 1, pageSize: 50 }),
    user ? listMcpServerCatalog(user.id) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6 p-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">MCP Servers</h1>
          <p className="text-sm text-muted-foreground">
            {total === 0
              ? "No MCP servers configured."
              : `${total} server${total === 1 ? "" : "s"} configured`}
          </p>
        </div>
        <NewMcpServerButton size="sm" />
      </header>

      <McpServerCatalog catalog={catalog} />

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
          <p className="text-sm text-muted-foreground max-w-md">
            Add a 3rd party MCP server (e.g. Linear, Notion, Context7) and
            wire its tools into specific agents. Tools are exposed to agents
            with a <code className="font-mono">{`<slug>__<tool>`}</code> prefix.
          </p>
          <NewMcpServerButton size="sm" label="Add your first MCP server" />
        </div>
      ) : (
        <McpServerList servers={items} />
      )}
    </div>
  );
}
