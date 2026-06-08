import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { AgentDetailPage } from "@/components/features/agents/agent-detail-page";
import { ErrorCode, isApiError } from "@/lib/api";
import { getAgentById } from "@/server/agents";
import { listAllAiProviders } from "@/server/ai-providers";

const ParamsSchema = z.object({
  id: z.string().uuid(),
  agentId: z.string().uuid(),
});

export default async function ProviderAgentDetailRoute({
  params,
}: {
  params: Promise<{ id: string; agentId: string }>;
}) {
  const resolved = await params;
  const parsed = ParamsSchema.safeParse(resolved);
  if (!parsed.success) notFound();

  let agent;
  try {
    agent = await getAgentById(parsed.data.agentId);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  // The agent must belong to the provider in the URL — otherwise the
  // breadcrumb and delete redirect would point at the wrong provider.
  if (agent.aiProviderId !== parsed.data.id) notFound();

  const providers = await listAllAiProviders();

  return (
    <div className="w-full space-y-4 p-4">
      <Link
        href={`/ai-providers/${parsed.data.id}`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        Back to provider
      </Link>

      <AgentDetailPage agent={agent} providers={providers} />
    </div>
  );
}
