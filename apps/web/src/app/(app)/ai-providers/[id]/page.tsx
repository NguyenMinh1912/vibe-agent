import { notFound } from "next/navigation";

import { ProviderDetailPage } from "@/components/features/ai-providers/provider-detail-page";
import { AGENT_TEMPLATES } from "@/lib/agent-catalog";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { listAgentsByProvider } from "@/server/agents";
import { getAiProviderById } from "@/server/ai-providers";

export default async function AiProviderDetailRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolved = await params;
  const parsed = IdSchema.safeParse(resolved);
  if (!parsed.success) notFound();

  let provider;
  try {
    provider = await getAiProviderById(parsed.data.id);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  const agents = await listAgentsByProvider(parsed.data.id);

  return (
    <div className="w-full space-y-4 p-6">
      <ProviderDetailPage
        provider={provider}
        agents={agents}
        templates={AGENT_TEMPLATES}
      />
    </div>
  );
}
