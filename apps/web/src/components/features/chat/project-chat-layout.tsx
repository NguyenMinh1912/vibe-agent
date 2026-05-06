"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import { IssueDrawer } from "@/components/features/issues/issue-drawer";
import {
  createProjectConversationRequest,
  getIssueRequest,
  listProjectConversationsRequest,
} from "@/lib/api-client";
import type { AgentDTO } from "@/lib/validations/agent-schema";
import type { ChatConversationDTO } from "@/lib/validations/chat-schema";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { ChatLayout } from "./chat-layout";
import type { ChatStoreOptions } from "./use-chat-store";

type Props = {
  project: ProjectDTO;
  agents: AgentDTO[];
  initialConversations: ChatConversationDTO[];
};

// Project-scoped wrapper around ChatLayout. Reuses the same store + UI
// but rewires create/list so the conversation lives on the project's
// kind='conversation' issue stream, not the global per-user list. Also
// hosts the IssueDrawer so the chat header's "Sessions" button can open
// the linked issue's sessions without leaving the chat tab.
export function ProjectChatLayout({
  project,
  agents,
  initialConversations,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Issues fetched on-demand when the user opens an issue from chat.
  // IssueDrawer renders "Issue not found" if the URL ?issue= id isn't
  // in this list, so we fetch lazily before pushing the URL param.
  const [issues, setIssues] = useState<IssueDTO[]>([]);

  const storeOptions = useMemo<ChatStoreOptions>(
    () => ({
      createConversation: (agentId) =>
        createProjectConversationRequest(project.id, { agentId }),
      listConversations: () => listProjectConversationsRequest(project.id),
    }),
    [project.id],
  );

  const handleOpenIssue = useCallback(
    async (issueId: string) => {
      if (!issues.some((i) => i.id === issueId)) {
        try {
          const fetched = await getIssueRequest(issueId);
          setIssues((prev) =>
            prev.some((i) => i.id === fetched.id) ? prev : [...prev, fetched],
          );
        } catch {
          // IssueDrawer will surface "Issue not found" if the fetch
          // fails — no separate toast needed for this entry point.
        }
      }
      const params = new URLSearchParams(searchParams.toString());
      params.set("issue", issueId);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [issues, pathname, router, searchParams],
  );

  const handleIssueUpdate = useCallback((updated: IssueDTO) => {
    setIssues((prev) =>
      prev.map((i) => (i.id === updated.id ? { ...i, ...updated } : i)),
    );
  }, []);

  return (
    <>
      <ChatLayout
        agents={agents}
        initialConversations={initialConversations}
        storeOptions={storeOptions}
        onOpenIssue={(id) => void handleOpenIssue(id)}
      />
      <IssueDrawer
        project={project}
        issues={issues}
        onIssueUpdate={handleIssueUpdate}
      />
    </>
  );
}
