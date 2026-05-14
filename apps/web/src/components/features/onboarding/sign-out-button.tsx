"use client";

import { useAuth } from "@/components/features/auth";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  const { logout } = useAuth();
  return (
    <Button variant="ghost" size="sm" onClick={() => logout()}>
      Sign out
    </Button>
  );
}
