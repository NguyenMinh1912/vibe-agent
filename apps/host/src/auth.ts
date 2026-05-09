import type { MiddlewareHandler } from "hono";

/**
 * Bearer-token auth for the host service. The token is a shared secret
 * configured via `HOST_SERVICE_TOKEN` on both the web and host processes;
 * since the host service binds to a private interface (loopback in dev,
 * a private container network in prod), this is sufficient for v1.
 *
 * The `/health` endpoint stays public so that liveness checks work
 * without distributing the token to load balancers / orchestrators.
 */
export function bearerAuth(token: string): MiddlewareHandler {
  return async (c, next) => {
    if (c.req.path === "/health") return next();

    const header = c.req.header("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match || match[1] !== token) {
      return c.json({ error: { code: "unauthorized" } }, 401);
    }
    return next();
  };
}
