import { InboxView } from "@/components/features/inbox";
import { listInbox } from "@/server/issues";

export default async function InboxPage() {
  const items = await listInbox({ limit: 50 });
  return <InboxView initialIssues={items} />;
}
