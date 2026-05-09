import { NewProviderButton } from "@/components/features/ai-providers/new-provider-button";
import { ProviderList } from "@/components/features/ai-providers/provider-list";
import { listAiProviders } from "@/server/ai-providers";

export default async function AiProvidersPage() {
  const { items, total } = await listAiProviders({ page: 1, pageSize: 50 });

  return (
    <div className="space-y-6 p-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">AI Providers</h1>
          <p className="text-sm text-muted-foreground">
            {total === 0
              ? "No providers yet."
              : `${total} provider${total === 1 ? "" : "s"}`}
          </p>
        </div>
        <NewProviderButton size="sm" />
      </header>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
          <p className="text-sm text-muted-foreground">
            Providers wrap a Claude config directory and expose a list of
            models that agents can pick from.
          </p>
          <NewProviderButton size="sm" label="Create your first provider" />
        </div>
      ) : (
        <ProviderList providers={items} />
      )}
    </div>
  );
}
