// Smoke test: round-trip through the host service using the same wire
// format the HTTP HostClient uses. Skips the full in-process delegation
// chain because that path imports `server-only` (Next.js-only).
//
// Usage:
//   pnpm host:dev                                    # in another terminal
//   pnpm --filter @vibe/web exec node scripts/host-client-smoke.mjs
import {
  HealthResponseSchema,
  ListRunningSessionsResponseSchema,
  PROTOCOL_VERSION,
} from "@vibe/host-protocol";

const baseUrl = process.env.HOST_SERVICE_URL ?? "http://127.0.0.1:4000";
const token = process.env.HOST_SERVICE_TOKEN ?? "dev-host-token-change-me";

async function call(path, schema) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: {
      authorization: `Bearer ${token}`,
      "x-host-protocol-version": PROTOCOL_VERSION,
    },
  });
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return schema.parse(await res.json());
}

console.log("health   ", await call("/v1/health", HealthResponseSchema));
console.log(
  "running  ",
  await call("/v1/sessions/running", ListRunningSessionsResponseSchema),
);
