import "server-only";

import { decryptSecret } from "@/lib/crypto/secret-box";
import type { Project } from "@/lib/db/schema/projects";

/**
 * Decrypt the per-project Bitbucket access token (VIBE-308), or `null`
 * when none is stored. The token is the fallback credential used for
 * Bitbucket REST pull-request operations when the project's `origin` is
 * SSH (or git's HTTPS credential helper has no usable secret).
 *
 * Only attempts decryption when both ciphertext columns are present, so
 * a project without a token never touches `VIBE_CICD_SECRET_KEY`.
 */
export function getProjectBitbucketToken(
  project: Pick<Project, "bitbucketTokenCipher" | "bitbucketTokenNonce">,
): string | null {
  if (!project.bitbucketTokenCipher || !project.bitbucketTokenNonce) {
    return null;
  }
  return decryptSecret({
    cipher: project.bitbucketTokenCipher,
    nonce: project.bitbucketTokenNonce,
  });
}
