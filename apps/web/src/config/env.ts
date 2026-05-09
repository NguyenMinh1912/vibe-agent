import "server-only";

import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  DATABASE_URL: z.string().url().optional(),

  AUTH_SECRET: z.string().min(32).optional(),

  AUTH_SESSION_COOKIE: z.string().min(1).default("vibe_session"),

  AUTH_SESSION_TTL_HOURS: z.coerce.number().int().positive().default(24 * 7),

  // Public base URL the spawned `claude` CLI uses to reach this app's
  // MCP endpoint. Written into the per-agent .mcp.json the launcher
  // hands to `claude --mcp-config`. Loopback default is fine for local
  // dev; set explicitly when running behind a reverse proxy or remote.
  APP_URL: z.string().url().default("http://localhost:3000"),

  // Base directory where per-provider Claude config folders are created
  // when a provider is added with a custom baseUrl / apiKey.
  // Defaults to ~/.vibe-agent/providers.
  PROVIDER_CONFIGS_DIR: z.string().optional(),

  // GitHub App credentials used by the per-project "Connect GitHub" flow.
  // All optional so the rest of the app boots without them; the Connect
  // endpoints return 422 GITHUB_NOT_CONFIGURED when client_id/secret are
  // missing.
  GITHUB_APP_CLIENT_ID: z.string().min(1).optional(),
  GITHUB_APP_CLIENT_SECRET: z.string().min(1).optional(),
  GITHUB_APP_NAME: z.string().min(1).optional(),

  // When `HOST_SERVICE_URL` is set (web → host calls cross the boundary
  // over HTTP) this token is the shared secret. The same value also
  // authorises the reverse direction — the host's outbox relay POSTs
  // events back to /api/v1/internal/agent-events/ingest with this in the
  // Authorization header.
  HOST_SERVICE_URL: z.string().url().optional(),
  HOST_SERVICE_TOKEN: z.string().min(1).optional(),
});

export type Env = z.infer<typeof EnvSchema>;

function loadEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${issues}`);
  }
  return parsed.data;
}

export const env = loadEnv();
