import type { ParsedRemote, ScmProvider } from "./types";

interface HostMatcher {
  provider: ScmProvider;
  host: string;
}

// Only the canonical SaaS hosts are recognised. Self-hosted GitHub
// Enterprise / Bitbucket Data Center use different hostnames and APIs
// and are out of scope (see VIBE-304 plan §12).
const HOSTS: HostMatcher[] = [
  { provider: "github", host: "github.com" },
  { provider: "bitbucket", host: "bitbucket.org" },
];

function stripGitSuffix(repo: string): string {
  return repo.replace(/\.git$/, "").replace(/\/+$/, "");
}

/**
 * Parse a git remote URL into its provider, owner/workspace and repo.
 *
 * Recognises both transports for each known host:
 *   - SSH   `git@<host>:<owner>/<repo>[.git]`
 *   - SSH   `ssh://git@<host>[:port]/<owner>/<repo>[.git]`
 *   - HTTPS `https://[user[:pass]@]<host>/<owner>/<repo>[.git]`
 *
 * Returns `null` for any unrecognised host so callers can produce a
 * provider-agnostic "unsupported remote" error.
 */
export function parseRemoteUrl(url: string): ParsedRemote | null {
  const trimmed = url.trim();

  for (const { provider, host } of HOSTS) {
    const hostEsc = host.replace(/\./g, "\\.");

    // scp-style SSH: git@host:owner/repo(.git)
    const scp = trimmed.match(
      new RegExp(`^[^@]+@${hostEsc}:([^/]+)/(.+?)$`, "i"),
    );
    if (scp) {
      return {
        provider,
        host,
        owner: scp[1],
        repo: stripGitSuffix(scp[2]),
        transport: "ssh",
      };
    }

    // ssh:// URL form
    const sshUrl = trimmed.match(
      new RegExp(`^ssh://[^@]+@${hostEsc}(?::\\d+)?/([^/]+)/(.+?)$`, "i"),
    );
    if (sshUrl) {
      return {
        provider,
        host,
        owner: sshUrl[1],
        repo: stripGitSuffix(sshUrl[2]),
        transport: "ssh",
      };
    }

    // https URL form (optional embedded credentials)
    const https = trimmed.match(
      new RegExp(`^https?://(?:[^@/]+@)?${hostEsc}/([^/]+)/(.+?)$`, "i"),
    );
    if (https) {
      return {
        provider,
        host,
        owner: https[1],
        repo: stripGitSuffix(https[2]),
        transport: "https",
      };
    }
  }

  return null;
}
