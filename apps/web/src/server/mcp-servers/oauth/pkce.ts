import "server-only";

import { createHash, randomBytes } from "node:crypto";

// PKCE per RFC 7636. Verifier is 32 random bytes base64url-encoded (43
// chars, within the 43–128 char window the spec mandates). Challenge is
// the SHA-256 hash of the verifier, also base64url. S256 only — plain
// is rejected by every modern AS anyway.
export type PkcePair = {
  codeVerifier: string;
  codeChallenge: string;
};

export function generatePkce(): PkcePair {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}
