import { NewProviderButton } from "@/components/features/ai-providers/new-provider-button";
import { ProviderList } from "@/components/features/ai-providers/provider-list";
import { listAiProviders } from "@/server/ai-providers";
import { ProviderKindSchema } from "@/lib/validations/ai-provider-schema";

const KIND_LABEL = { claude: "Claude", codex: "Codex" } as const;

export default async function AiProvidersPage({
  searchParams,
}: {
  searchParams: Promise<{ agent?: string }>;
}) {
  const { agent } = await searchParams;
  const kind = ProviderKindSchema.safeParse(agent).data;

  const { items, total } = await listAiProviders({
    page: 1,
    pageSize: 50,
    kind,
  });

  const title = kind ? `${KIND_LABEL[kind]} providers` : "AI Providers";

  return (
    <div className="space-y-6 p-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">
            {total === 0
              ? "No providers yet."
              : `${total} provider${total === 1 ? "" : "s"}`}
          </p>
        </div>
        <NewProviderButton size="sm" defaultKind={kind} />
      </header>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
          <p className="text-sm text-muted-foreground">
            {kind === "codex"
              ? "Codex providers expose a list of models that codex agents can pick from."
              : kind === "claude"
                ? "Claude providers wrap a config directory and expose a list of models that agents can pick from."
                : "Providers expose a list of models that agents can pick from."}
          </p>
          <NewProviderButton
            size="sm"
            label="Create your first provider"
            defaultKind={kind}
          />
        </div>
      ) : (
        <ProviderList providers={items} />
      )}
    </div>
  );
}
