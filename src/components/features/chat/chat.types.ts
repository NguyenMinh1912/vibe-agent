export type ChatMessageRole = "user" | "assistant";

export type ChatMessage = {
  id: string;
  role: ChatMessageRole;
  content: string;
  createdAt: string;
};

export type ChatConversation = {
  id: string;
  agentId: string;
  agentName: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
};
