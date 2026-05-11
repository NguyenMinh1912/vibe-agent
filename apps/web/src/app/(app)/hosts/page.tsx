import { redirect } from "next/navigation";

import { HostsView } from "@/components/features/hosts/hosts-view";
import { getCurrentUser } from "@/server/auth";
import { listHostsForUser } from "@/server/hosts";

export default async function HostsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const hosts = await listHostsForUser(user.id);

  return <HostsView hosts={hosts} />;
}
