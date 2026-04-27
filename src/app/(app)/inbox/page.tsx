import { InboxView } from "@/components/features/inbox";
import { listInbox } from "@/server/issues";
import { listProjects } from "@/server/projects";

export default async function InboxPage() {
  const [items, projectsPage] = await Promise.all([
    listInbox({ limit: 50 }),
    listProjects({ page: 1, pageSize: 100 }),
  ]);
  return <InboxView initialIssues={items} projects={projectsPage.items} />;
}
