import { redirect } from "next/navigation";

import { HostsView } from "@/components/features/hosts/hosts-view";
import { env } from "@/config/env";
import { getCurrentUser } from "@/server/auth";
import { listHostsForUser } from "@/server/hosts";

export default async function HostsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Host pairing is irrelevant in in-process mode (the install.sh
  // default). Keep the route inert so the hidden nav link can't be
  // reached directly (VIBE-360).
  if (env.VIBE_IN_PROCESS_HOST) redirect("/home");

  const hosts = await listHostsForUser(user.id);

  return <HostsView hosts={hosts} />;
}
