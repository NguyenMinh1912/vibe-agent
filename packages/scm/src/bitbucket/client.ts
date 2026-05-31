import { ScmError } from "../errors";
import type {
  CreatePullRequestInput,
  ListPullRequestsQuery,
  MergeMethod,
  ScmPullRequest,
} from "../types";
import { toScmPullRequest } from "./map";
import type {
  BitbucketError,
  BitbucketPaginated,
  BitbucketPullRequest,
} from "./payloads";

export type BitbucketAuth =
  | { kind: "basic"; username: string; password: string }
  | { kind: "bearer"; token: string };

/** Minimal response surface so we don't depend on DOM/undici fetch typings. */
export interface HttpResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}

export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<HttpResponse>;

export interface BitbucketClientOptions {
  workspace: string;
  repoSlug: string;
  auth: BitbucketAuth;
  /** Defaults to the global `fetch`. */
  fetchImpl?: FetchLike;
  /** Defaults to `https://api.bitbucket.org/2.0`. */
  baseUrl?: string;
  /** Per-request timeout in ms. Defaults to 15s. */
  timeoutMs?: number;
}

const DEFAULT_BASE_URL = "https://api.bitbucket.org/2.0";
const MAX_PAGELEN = 50;

/**
 * Hand-rolled Bitbucket Cloud REST API 2.0 client. No third-party SDK —
 * just `fetch`. Throws {@link ScmError} on any non-2xx so the app layer
 * can translate `kind` into its own error type.
 */
export class BitbucketClient {
  private readonly workspace: string;
  private readonly repoSlug: string;
  private readonly auth: BitbucketAuth;
  private readonly fetchImpl: FetchLike;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(opts: BitbucketClientOptions) {
    this.workspace = opts.workspace;
    this.repoSlug = opts.repoSlug;
    this.auth = opts.auth;
    this.fetchImpl =
      opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
    this.baseUrl = opts.baseUrl ?? DEFAULT_BASE_URL;
    this.timeoutMs = opts.timeoutMs ?? 15_000;
    if (!this.fetchImpl) {
      throw new ScmError("io", "No fetch implementation available");
    }
  }

  async createPullRequest(
    input: CreatePullRequestInput,
  ): Promise<{ url: string }> {
    const body: Record<string, unknown> = {
      title: input.title,
      description: input.body ?? "",
      source: { branch: { name: input.headBranch } },
    };
    if (input.baseBranch) {
      body.destination = { branch: { name: input.baseBranch } };
    }
    if (input.draft) body.draft = true;

    const pr = await this.request<BitbucketPullRequest>(
      "POST",
      this.repoPath("/pullrequests"),
      body,
    );
    const url = pr.links?.html?.href;
    if (!url) {
      throw new ScmError(
        "unprocessable",
        "Bitbucket created the pull request but returned no web URL",
      );
    }
    return { url };
  }

  async getPullRequest(id: number): Promise<ScmPullRequest> {
    const pr = await this.request<BitbucketPullRequest>(
      "GET",
      this.repoPath(`/pullrequests/${id}`),
    );
    return toScmPullRequest(pr);
  }

  async listPullRequests(
    query: ListPullRequestsQuery,
  ): Promise<{ items: ScmPullRequest[]; total: number }> {
    const params = new URLSearchParams();
    params.set("page", String(query.page));
    params.set("pagelen", String(Math.min(query.pageSize, MAX_PAGELEN)));
    params.set("sort", "-updated_on");
    for (const state of mapStateFilter(query.state)) {
      params.append("state", state);
    }

    const payload = await this.request<BitbucketPaginated<BitbucketPullRequest>>(
      "GET",
      this.repoPath(`/pullrequests?${params.toString()}`),
    );
    const items = (payload.values ?? []).map(toScmPullRequest);
    const total = typeof payload.size === "number" ? payload.size : items.length;
    return { items, total };
  }

  async mergePullRequest(id: number, method: MergeMethod): Promise<void> {
    await this.request<unknown>(
      "POST",
      this.repoPath(`/pullrequests/${id}/merge`),
      { merge_strategy: mapMergeStrategy(method) },
    );
  }

  private repoPath(suffix: string): string {
    return `${this.baseUrl}/repositories/${encodeURIComponent(
      this.workspace,
    )}/${encodeURIComponent(this.repoSlug)}${suffix}`;
  }

  private authHeader(): string {
    if (this.auth.kind === "bearer") return `Bearer ${this.auth.token}`;
    const raw = `${this.auth.username}:${this.auth.password}`;
    return `Basic ${Buffer.from(raw, "utf8").toString("base64")}`;
  }

  private async request<T>(
    method: string,
    url: string,
    body?: unknown,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let res: HttpResponse;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: this.authHeader(),
          Accept: "application/json",
          ...(body === undefined
            ? {}
            : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      throw new ScmError("io", `Bitbucket request failed: ${describe(err)}`, {
        cause: err,
      });
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text().catch(() => "");
    if (!res.ok) throw toScmError(res.status, text);

    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch (err) {
      throw new ScmError(
        "io",
        "Bitbucket returned a non-JSON response body",
        { status: res.status, cause: err },
      );
    }
  }
}

function mapStateFilter(state: ListPullRequestsQuery["state"]): string[] {
  switch (state) {
    case "open":
      return ["OPEN"];
    case "closed":
      return ["MERGED", "DECLINED", "SUPERSEDED"];
    case "all":
      return [];
  }
}

function mapMergeStrategy(method: MergeMethod): string {
  switch (method) {
    case "squash":
      return "squash";
    // Bitbucket has no true rebase-merge; fast-forward is the closest.
    case "rebase":
      return "fast_forward";
    case "merge":
      return "merge_commit";
  }
}

function toScmError(status: number, text: string): ScmError {
  const message = extractBitbucketMessage(text) ?? `HTTP ${status}`;
  if (status === 401 || status === 403) {
    return new ScmError(
      "auth",
      `Bitbucket auth failed (${status}): ${message}. Check the app password / token and that it has Pull requests: Write scope.`,
      { status },
    );
  }
  if (status === 404) {
    return new ScmError("not_found", `Bitbucket resource not found: ${message}`, {
      status,
    });
  }
  if (status === 429) {
    return new ScmError("rate_limit", `Bitbucket rate limit hit: ${message}`, {
      status,
    });
  }
  return new ScmError("unprocessable", `Bitbucket error (${status}): ${message}`, {
    status,
  });
}

function extractBitbucketMessage(text: string): string | null {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as BitbucketError;
    return parsed.error?.message ?? parsed.error?.detail ?? null;
  } catch {
    return text.slice(0, 300);
  }
}

function describe(err: unknown): string {
  if (err instanceof Error) {
    return err.name === "AbortError" ? "request timed out" : err.message;
  }
  return String(err);
}
