import { redirect } from "next/navigation";

import { HostList } from "@/components/features/hosts/host-list";
import { NewHostButton } from "@/components/features/hosts/new-host-button";
import { getCurrentUser } from "@/server/auth";
import { listHostsForUser } from "@/server/hosts";

export default async function HostsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const hosts = await listHostsForUser(user.id);

  return (
    <div className="space-y-6 p-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Hosts</h1>
          <p className="text-sm text-muted-foreground">
            {hosts.length === 0
              ? "No hosts connected yet."
              : `${hosts.length} host${hosts.length === 1 ? "" : "s"}`}
          </p>
        </div>
        <NewHostButton size="sm" />
      </header>

      {hosts.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
          <p className="max-w-md text-sm text-muted-foreground">
            A host is a local machine running the vibe-agent process. Connect
            one to run sessions on your hardware — generate an API key here
            and paste it into your local agent&apos;s config to pair them.
          </p>
          <NewHostButton size="sm" label="Connect your first host" />
        </div>
      ) : (
        <HostList hosts={hosts} />
      )}
    </div>
  );
}
