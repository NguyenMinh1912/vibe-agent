import { redirect } from "next/navigation";

import { ChatLayout } from "@/components/features/chat/chat-layout";
import { listAgents } from "@/server/agents";
import { getCurrentUser } from "@/server/auth";
import { listConversations } from "@/server/chat";

export default async function ChatPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/api/v1/auth/logout");

  const [{ items: agents }, conversations] = await Promise.all([
    listAgents({ page: 1, pageSize: 100 }),
    listConversations(user.id),
  ]);

  return (
    <ChatLayout agents={agents} initialConversations={conversations} />
  );
}
