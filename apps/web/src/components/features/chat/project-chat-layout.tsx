"use client";

import { useMemo } from "react";

import {
  createProjectConversationRequest,
  listProjectConversationsRequest,
} from "@/lib/api-client";
import type { AgentDTO } from "@/lib/validations/agent-schema";
import type { ChatConversationDTO } from "@/lib/validations/chat-schema";

import { ChatLayout } from "./chat-layout";
import type { ChatStoreOptions } from "./use-chat-store";

type Props = {
  projectId: string;
  agents: AgentDTO[];
  initialConversations: ChatConversationDTO[];
};

// Project-scoped wrapper around ChatLayout. Reuses the same store + UI
// but rewires create/list so the conversation lives on the project's
// kind='conversation' issue stream, not the global per-user list.
export function ProjectChatLayout({
  projectId,
  agents,
  initialConversations,
}: Props) {
  const storeOptions = useMemo<ChatStoreOptions>(
    () => ({
      createConversation: (agentId) =>
        createProjectConversationRequest(projectId, { agentId }),
      listConversations: () => listProjectConversationsRequest(projectId),
    }),
    [projectId],
  );

  return (
    <ChatLayout
      agents={agents}
      initialConversations={initialConversations}
      storeOptions={storeOptions}
    />
  );
}
