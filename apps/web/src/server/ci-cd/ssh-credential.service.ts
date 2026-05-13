import "server-only";

import { createHash } from "node:crypto";

import { ApiError } from "@/lib/api";
import { parseWorkflowSpec } from "@/lib/ci-cd/spec-parse";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret-box";
import {
  toSshCredentialDTO,
  type CicdSshAuthType,
  type CicdSshCredentialDTO,
} from "@/lib/validations/ci-cd-schema";
import { findProjectById } from "@/server/projects/project.repository";

import {
  deleteSshCredential as deleteRow,
  findSshCredentialById,
  findSshCredentialByName,
  insertSshCredential,
  listSshCredentialsByProject,
  listWorkflowsByProject,
  updateSshCredential as updateRow,
} from "./repository";

export async function listSshCredentials(
  projectId: string,
): Promise<CicdSshCredentialDTO[]> {
  const rows = await listSshCredentialsByProject(projectId);
  return rows.map(toSshCredentialDTO);
}

export async function createSshCredential(input: {
  projectId: string;
  name: string;
  host: string;
  port?: number;
  user: string;
  authType: CicdSshAuthType;
  secret: string;
  createdBy: string | null;
}): Promise<CicdSshCredentialDTO> {
  const project = await findProjectById(input.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const existing = await findSshCredentialByName(input.projectId, input.name);
  if (existing) {
    throw ApiError.conflict(
      `A credential named "${input.name}" already exists in this project`,
    );
  }

  const enc = encryptSecret(input.secret);
  const row = await insertSshCredential({
    projectId: input.projectId,
    name: input.name,
    host: input.host,
    port: input.port ?? 22,
    user: input.user,
    authType: input.authType,
    secretCipher: enc.cipher,
    secretNonce: enc.nonce,
    fingerprint: fingerprintFor(input.authType, input.secret),
    createdBy: input.createdBy,
  });
  return toSshCredentialDTO(row);
}

export async function updateSshCredentialFields(input: {
  id: string;
  name?: string;
  host?: string;
  port?: number;
  user?: string;
  authType?: CicdSshAuthType;
  secret?: string;
}): Promise<CicdSshCredentialDTO> {
  const existing = await findSshCredentialById(input.id);
  if (!existing) throw ApiError.notFound("Credential not found");

  // Rename: block if any workflow's YAML references the old name.
  // Workflows store the name in the YAML body, not a foreign key, so this
  // is the only way to keep them in sync without rewriting their spec.
  if (input.name && input.name !== existing.name) {
    const referenced = await isCredentialReferenced(
      existing.projectId,
      existing.name,
    );
    if (referenced) {
      throw ApiError.conflict(
        `Rename blocked — workflows reference "${existing.name}". Update those workflows first.`,
      );
    }
    const conflict = await findSshCredentialByName(
      existing.projectId,
      input.name,
    );
    if (conflict && conflict.id !== existing.id) {
      throw ApiError.conflict(
        `A credential named "${input.name}" already exists in this project`,
      );
    }
  }

  // Changing auth type without supplying a new secret would leave us with
  // a ciphertext that no longer matches the auth type — refuse.
  if (input.authType && input.authType !== existing.authType && !input.secret) {
    throw ApiError.unprocessable(
      "Changing auth type requires supplying the new secret",
    );
  }

  const updates: Parameters<typeof updateRow>[1] = {};
  if (input.name) updates.name = input.name;
  if (input.host) updates.host = input.host;
  if (input.port != null) updates.port = input.port;
  if (input.user) updates.user = input.user;
  if (input.authType) updates.authType = input.authType;
  if (input.secret) {
    const enc = encryptSecret(input.secret);
    updates.secretCipher = enc.cipher;
    updates.secretNonce = enc.nonce;
    updates.fingerprint = fingerprintFor(
      input.authType ?? existing.authType,
      input.secret,
    );
  }

  const row = await updateRow(input.id, updates);
  if (!row) throw ApiError.notFound("Credential not found");
  return toSshCredentialDTO(row);
}

export async function deleteSshCredential(id: string): Promise<void> {
  const existing = await findSshCredentialById(id);
  if (!existing) throw ApiError.notFound("Credential not found");
  const referenced = await isCredentialReferenced(
    existing.projectId,
    existing.name,
  );
  if (referenced) {
    throw ApiError.conflict(
      `Delete blocked — workflows reference "${existing.name}". Remove those references first.`,
    );
  }
  await deleteRow(id);
}

export type ResolvedCredential = {
  id: string;
  host: string;
  port: number;
  user: string;
  authType: "key" | "password";
  secret: string;
};

/**
 * Loads a credential and decrypts its secret in-memory. The decrypted
 * value never leaves the caller — the host writes it to a 0600 tempfile
 * for SSH key auth or pipes it via SSHPASS env for password auth.
 */
export async function resolveCredential(input: {
  projectId: string;
  name: string;
}): Promise<ResolvedCredential> {
  const row = await findSshCredentialByName(input.projectId, input.name);
  if (!row) {
    throw ApiError.unprocessable(
      `SSH credential "${input.name}" not found in this project`,
    );
  }
  const secret = decryptSecret({
    cipher: row.secretCipher,
    nonce: row.secretNonce,
  });
  return {
    id: row.id,
    host: row.host,
    port: row.port,
    user: row.user,
    authType: row.authType,
    secret,
  };
}

/**
 * Returns the set of credential names referenced by any workflow in the
 * project. Used to block rename/delete of credentials currently in use.
 *
 * Scans workflow specs by parsing their YAML; this is O(workflows ×
 * steps), fine for the workflow counts we expect (<100).
 */
export async function listReferencedCredentialNames(
  projectId: string,
): Promise<Set<string>> {
  const workflows = await listWorkflowsByProject(projectId);
  const refs = new Set<string>();
  for (const wf of workflows) {
    const parsed = parseWorkflowSpec(wf.spec);
    if (!parsed.ok) continue;
    for (const step of parsed.spec.steps) {
      if (step.type === "ssh") refs.add(step.credential);
    }
  }
  return refs;
}

async function isCredentialReferenced(
  projectId: string,
  name: string,
): Promise<boolean> {
  const refs = await listReferencedCredentialNames(projectId);
  return refs.has(name);
}

function fingerprintFor(
  authType: CicdSshAuthType,
  secret: string,
): string | null {
  // Don't store anything for passwords — fingerprinting them would leak
  // info if the DB is compromised. For keys we use sha256 of the secret
  // content, truncated for display.
  if (authType === "password") return null;
  return `SHA256:${createHash("sha256").update(secret).digest("base64").slice(0, 32)}`;
}
