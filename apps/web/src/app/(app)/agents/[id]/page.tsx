import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AgentDetailPage } from "@/components/features/agents/agent-detail-page";
import { env } from "@/config/env";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getAgentById } from "@/server/agents";
import { listAllAiProviders } from "@/server/ai-providers";

export default async function AgentDetailRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolved = await params;
  const parsed = IdSchema.safeParse(resolved);
  if (!parsed.success) notFound();

  let agent;
  try {
    agent = await getAgentById(parsed.data.id);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  const providers = await listAllAiProviders();

  return (
    <div className="w-full space-y-4 p-4">
      <Link
        href="/agents"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        All agents
      </Link>

      <AgentDetailPage
        agent={agent}
        providers={providers}
        appRuntime={env.VIBE_AGENT_RUNTIME}
      />
    </div>
  );
}
