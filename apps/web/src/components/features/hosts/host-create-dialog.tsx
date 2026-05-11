"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiClientError, createHostRequest } from "@/lib/api-client";
import {
  CreateHostSchema,
  type CreatedHostKeyDTO,
} from "@/lib/validations/host-schema";

import { HostKeyModal } from "./host-key-modal";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function HostCreateDialog({ open, onOpenChange }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<CreatedHostKeyDTO | null>(null);

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    if (!next) {
      setName("");
      setError(null);
    }
    onOpenChange(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const parsed = CreateHostSchema.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      setSubmitting(false);
      return;
    }
    try {
      const result = await createHostRequest(parsed.data);
      setCreated(result);
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Connect a new host</DialogTitle>
            <DialogDescription>
              Give the host a name so you can recognise it later. We&apos;ll
              generate an API key on the next screen — paste it into your
              local agent&apos;s config to connect it to this web app.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={handleSubmit} noValidate>
            <div className="space-y-2">
              <Label htmlFor="host-name">Name</Label>
              <Input
                id="host-name"
                autoFocus
                placeholder="MacBook Pro"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={100}
              />
            </div>

            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => handleOpenChange(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Creating…" : "Generate key"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {created ? (
        <HostKeyModal
          open
          onOpenChange={(next) => {
            if (!next) setCreated(null);
          }}
          hostName={created.host.name}
          token={created.token}
        />
      ) : null}
    </>
  );
}
