"use client";

import { KeyRound, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createSshCredentialRequest,
  deleteSshCredentialRequest,
} from "@/lib/api-client";
import { ApiClientError } from "@/lib/api-client/fetch";
import { formatDateTime } from "@/lib/date-format";
import type {
  CicdSshAuthType,
  CicdSshCredentialDTO,
} from "@/lib/validations/ci-cd-schema";

export function SshCredentialsPanel({
  projectId,
  initialCredentials,
}: {
  projectId: string;
  initialCredentials: CicdSshCredentialDTO[];
}) {
  const [credentials, setCredentials] = useState(initialCredentials);
  const [creating, setCreating] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form state
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("22");
  const [user, setUser] = useState("");
  const [authType, setAuthType] = useState<CicdSshAuthType>("key");
  const [secret, setSecret] = useState("");

  function resetForm() {
    setName("");
    setHost("");
    setPort("22");
    setUser("");
    setAuthType("key");
    setSecret("");
    setCreating(false);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const created = await createSshCredentialRequest(projectId, {
        name,
        host,
        port: Number.parseInt(port, 10) || 22,
        user,
        authType,
        secret,
      });
      setCredentials((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      toast.success("Credential added");
      resetForm();
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to create",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string, credName: string) {
    if (!confirm(`Delete credential "${credName}"?`)) return;
    try {
      await deleteSshCredentialRequest(id);
      setCredentials((prev) => prev.filter((c) => c.id !== id));
      toast.success("Credential deleted");
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to delete",
      );
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold">SSH credentials</h2>
          <p className="text-xs text-muted-foreground">
            Encrypted at rest. Referenced by name from workflow YAML.
          </p>
        </div>
        {!creating && (
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" />
            New credential
          </Button>
        )}
      </div>

      {creating && (
        <form
          onSubmit={handleCreate}
          className="space-y-3 rounded-md border bg-card p-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="cred-name">Name</Label>
              <Input
                id="cred-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="staging-server"
                required
              />
            </div>
            <div>
              <Label htmlFor="cred-host">Host</Label>
              <Input
                id="cred-host"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="deploy.example.com"
                required
              />
            </div>
            <div>
              <Label htmlFor="cred-port">Port</Label>
              <Input
                id="cred-port"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                type="number"
              />
            </div>
            <div>
              <Label htmlFor="cred-user">User</Label>
              <Input
                id="cred-user"
                value={user}
                onChange={(e) => setUser(e.target.value)}
                placeholder="deploy"
                required
              />
            </div>
          </div>

          <div>
            <Label>Auth type</Label>
            <div className="mt-1 flex gap-3 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="auth"
                  checked={authType === "key"}
                  onChange={() => setAuthType("key")}
                />
                Private key
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="auth"
                  checked={authType === "password"}
                  onChange={() => setAuthType("password")}
                />
                Password
              </label>
            </div>
          </div>

          <div>
            <Label htmlFor="cred-secret">
              {authType === "key" ? "Private key" : "Password"}
            </Label>
            <textarea
              id="cred-secret"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              required
              spellCheck={false}
              className="min-h-[120px] w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder={
                authType === "key"
                  ? "-----BEGIN OPENSSH PRIVATE KEY-----\n..."
                  : ""
              }
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Stored encrypted with AES-256-GCM. Never returned via the API.
            </p>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={resetForm}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving…" : "Save credential"}
            </Button>
          </div>
        </form>
      )}

      {credentials.length === 0 && !creating ? (
        <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          No credentials yet. Add one to use SSH steps in your workflows.
        </div>
      ) : credentials.length > 0 ? (
        <div className="divide-y rounded-md border">
          {credentials.map((c) => (
            <div key={c.id} className="flex items-center gap-3 px-4 py-3">
              <KeyRound className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{c.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  <span className="font-mono">
                    {c.user}@{c.host}:{c.port}
                  </span>
                  {" · "}
                  {c.authType}
                  {c.fingerprint && (
                    <>
                      {" · "}
                      <span className="font-mono text-[10px]">
                        {c.fingerprint}
                      </span>
                    </>
                  )}
                  {" · "}added {formatDateTime(c.createdAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDelete(c.id, c.name)}
                aria-label="Delete credential"
                className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
