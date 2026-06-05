import "server-only";

import { z } from "zod";

const EnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),

    DATABASE_URL: z.string().url().optional(),

    AUTH_SECRET: z.string().min(32).optional(),

    AUTH_SESSION_COOKIE: z.string().min(1).default("vibe_session"),

    AUTH_SESSION_TTL_HOURS: z.coerce.number().int().positive().default(24 * 7),

    // Public base URL the spawned `claude` CLI uses to reach this app's
    // MCP endpoint. Written into the per-agent .mcp.json the launcher
    // hands to `claude --mcp-config`. Also used as the dial target when
    // a paired host service POSTs outbox events back. Loopback default
    // is fine for local dev; set explicitly when running behind a
    // reverse proxy or remote.
    VIBE_WEB_URL: z.string().url().default("http://localhost:3000"),

    // Base directory where per-provider Claude config folders are created
    // when a provider is added with a custom baseUrl / apiKey.
    // Defaults to ~/.vibe-agent/providers.
    PROVIDER_CONFIGS_DIR: z.string().optional(),

    // Directory where user-uploaded files (pasted/dropped comment images)
    // are stored on the web app's local filesystem. The browser fetches
    // thumbnails from here via /api/v1/uploads/<id>; the bytes are also
    // pushed to the session's host on demand so the CLI can read them.
    // Defaults to ~/.vibe-agent/uploads.
    VIBE_UPLOADS_DIR: z.string().optional(),

    // Symmetric key for encrypting 3rd-party MCP server headers at
    // rest. Base64-encoded 32 bytes (`openssl rand -base64 32`).
    // Optional at boot — MCP-server CRUD throws when headers are
    // configured but the key is missing.
    MCP_SECRET_KEY: z.string().min(1).optional(),

    // Roll-out flag for the 3rd-party MCP server OAuth login flow
    // (VIBE-229). Off by default; the form hides the OAuth controls
    // and the /oauth/* routes return 422 when disabled, so existing
    // header-auth servers are unaffected.
    MCP_OAUTH_ENABLED: z
      .union([z.literal("true"), z.literal("false")])
      .default("false")
      .transform((v) => v === "true"),

    // Allow MCP server URLs that resolve to loopback / private / link-local
    // hosts. The default-deny is SSRF protection for multi-tenant
    // deployments; vibe-agent is typically self-hosted so the operator can
    // opt in to wire up MCP servers running on the same machine
    // (e.g. http://localhost:9000/sse). Has no effect outside production
    // — loopback already works in development and test.
    MCP_ALLOW_LOCAL_URLS: z
      .union([z.literal("true"), z.literal("false")])
      .default("false")
      .transform((v) => v === "true"),

    // Object storage (S3-compatible: real AWS S3 or MinIO).
    // All optional so the app boots without object storage configured;
    // getObjectStorage() throws OBJECT_STORAGE_NOT_CONFIGURED until the
    // required fields are set. Leave S3_ENDPOINT unset to target real
    // AWS S3; set it (and S3_FORCE_PATH_STYLE=true) for MinIO/other
    // S3-compatible services.
    S3_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string().min(1).optional(),
    S3_BUCKET: z.string().min(1).optional(),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_FORCE_PATH_STYLE: z
      .union([z.literal("true"), z.literal("false")])
      .default("false")
      .transform((v) => v === "true"),
    S3_PRESIGN_TTL_SECONDS: z.coerce.number().int().positive().default(900),

    // Feature flag for VIBE-241: enables the "Install host on this server"
    // wizard. The wizard spawns child processes / runs `docker run` on
    // the machine hosting the web app, which is the right behaviour for
    // self-hosted deployments but never makes sense in a multi-tenant
    // SaaS install. Defaults `true`; flip to `false` to hide the UI and
    // refuse the API.
    VIBE_ALLOW_LOCAL_INSTALL: z
      .union([z.literal("true"), z.literal("false")])
      .default("true")
      .transform((v) => v === "true"),

    // VIBE-357 / VIBE-362: in-process host mode. When on, routes that would
    // otherwise hard-require a configured host (filesystem browse /
    // create-folder, and thus project creation) fall back to the in-process
    // client instead of rejecting with `HOST_NOT_CONFIGURED`, and the /hosts
    // UI is hidden — the web server's filesystem IS the user's machine.
    //
    // Defaults `true` so a bare co-located web process (dev, an install that
    // declined an admin) stays usable without pairing. The install.sh flow
    // no longer relies on this: it auto-provisions a paired "local" host and
    // runs the web app with VIBE_IN_PROCESS_HOST=false (pair mode is the one
    // supported method — VIBE-362). A multi-tenant SaaS deployment MUST also
    // set this `false` (alongside VIBE_ALLOW_LOCAL_INSTALL=false) so users
    // can't browse the web server's filesystem (the VIBE-169 guarantee).
    VIBE_IN_PROCESS_HOST: z
      .union([z.literal("true"), z.literal("false")])
      .default("true")
      .transform((v) => v === "true"),

    // Feature flag: route CI/CD runs through the host service (apps/host)
    // and consume lifecycle events via the outbox ingest endpoint. Now
    // on by default — every triggered run requires a paired host
    // registered via /hosts. Set to `false` to fall back to the legacy
    // in-process orchestrator while it's still in the tree (legacy
    // path is removed in VIBE-145 phase H5.3 / H5.5).
    CICD_RUN_ON_HOST: z
      .union([z.literal("true"), z.literal("false")])
      .default("true")
      .transform((v) => v === "true"),

    // Firebase Cloud Messaging — all three are required to enable the FCM
    // channel. Missing/invalid means the channel skips registration and
    // the system silently falls back to WebSocket-only delivery.
    //
    // Public config (sent to the browser, also injected into the dynamic
    // service worker). One JSON blob keeps the env file readable —
    // Firebase consoles already give you this shape in copy-paste form.
    NEXT_PUBLIC_FIREBASE_CONFIG: z.string().min(1).optional(),
    // VAPID public key from Firebase → Project settings → Cloud Messaging
    // → Web push certificates. Required for `getToken()` on the browser.
    NEXT_PUBLIC_FIREBASE_VAPID_KEY: z.string().min(1).optional(),
    // Server-only. Base64-encoded service account JSON downloaded from
    // Firebase → Project settings → Service accounts. We use base64 so
    // the value survives single-line env files and CI secret stores.
    FCM_SERVICE_ACCOUNT_JSON_B64: z.string().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    // If any S3 var is set, all required ones must be set — half-configured
    // object storage should fail at boot, not on first presign request.
    const required = {
      S3_REGION: data.S3_REGION,
      S3_BUCKET: data.S3_BUCKET,
      S3_ACCESS_KEY_ID: data.S3_ACCESS_KEY_ID,
      S3_SECRET_ACCESS_KEY: data.S3_SECRET_ACCESS_KEY,
    };
    const anySet = Object.values(required).some(Boolean) || data.S3_ENDPOINT;
    const allSet = Object.values(required).every(Boolean);
    if (anySet && !allSet) {
      for (const [key, value] of Object.entries(required)) {
        if (!value) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message:
              "All of S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY must be set when object storage is configured.",
          });
        }
      }
    }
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
