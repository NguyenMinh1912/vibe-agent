import { ChatLayout } from "@/components/features/chat/chat-layout";
import { listAgents } from "@/server/agents";

export default async function ChatPage() {
  const { items: agents } = await listAgents({ page: 1, pageSize: 100 });

  return <ChatLayout agents={agents} />;
}
