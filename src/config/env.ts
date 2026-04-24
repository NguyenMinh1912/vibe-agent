import "server-only";

import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  DATABASE_URL: z.string().url().optional(),

  REPO_BASE_PATH: z.string().min(1).optional(),

  AUTH_SECRET: z.string().min(32).optional(),

  AUTH_SESSION_COOKIE: z.string().min(1).default("vibe_session"),

  AUTH_SESSION_TTL_HOURS: z.coerce.number().int().positive().default(24 * 7),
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
