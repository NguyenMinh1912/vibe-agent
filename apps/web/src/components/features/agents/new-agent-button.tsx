"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

type Props = {
  variant?: "default" | "secondary" | "outline" | "ghost";
  size?: "default" | "sm" | "lg";
  label?: string;
};

export function NewAgentButton({
  variant = "default",
  size = "default",
  label = "New agent",
}: Props) {
  const router = useRouter();
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      onClick={() => router.push("/agents/new")}
    >
      <Plus className="size-4" />
      {label}
    </Button>
  );
}
