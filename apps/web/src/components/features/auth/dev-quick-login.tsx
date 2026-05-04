"use client";

import { Button } from "@/components/ui/button";
import { DEV_SEED_USERS, type DevSeedUser } from "@/lib/dev/seed-users";

type DevQuickLoginProps = {
  onSelect: (user: DevSeedUser) => void;
  disabled?: boolean;
};

export function DevQuickLogin({ onSelect, disabled }: DevQuickLoginProps) {
  if (process.env.NODE_ENV !== "development") return null;

  return (
    <div className="mt-6 space-y-2 rounded-md border border-dashed border-border p-3">
      <p className="text-xs font-medium text-muted-foreground">
        Dev quick login
      </p>
      <p className="text-xs text-muted-foreground">
        Click a user to fill the form and sign in. Run{" "}
        <code className="rounded bg-muted px-1 py-0.5 text-[11px]">
          pnpm db:seed:dev
        </code>{" "}
        first.
      </p>
      <div className="grid grid-cols-2 gap-1.5 pt-1">
        {DEV_SEED_USERS.map((user) => (
          <Button
            key={user.email}
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => onSelect(user)}
            className="justify-start font-normal"
            title={`${user.email} / ${user.password}`}
          >
            <span className="truncate">{user.name}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}
